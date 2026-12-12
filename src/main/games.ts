import { app, dialog, net, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import { basename } from 'path'
import fs from 'fs'
import {
  getSettings,
  saveSettings,
  readGames,
  writeGames,
  saveIconFromBuffer,
  saveCoverFromBuffer,
  saveCoverFromDataUrl,
  removeIcon,
  toGame,
  type StoredGame
} from './store'
import { fetchStoreMetadata } from './stores'
import { resolveEpicArtUrl } from './store-scan'
import { lookupLaunchBoxArt } from './launchbox'
import { fetchEpicPreview, fetchSteamPreview } from './previews'
import { fetchXboxProduct } from './xbox'
import type { Game, GamePreview, GameUpdate } from '../shared/types'

function findGame(id: string): StoredGame {
  const game = readGames().find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  return game
}

export function listGames(): Game[] {
  return readGames().map(toGame)
}

/** Preview media and description for the Library's detail sheet. */
export async function getGamePreview(id: string): Promise<GamePreview> {
  const game = findGame(id)
  const fallback: GamePreview = { description: game.description ?? null, images: [] }

  if (game.source === 'steam' && game.storeId) {
    const preview = await fetchSteamPreview(game.storeId)
    return {
      description: preview.description ?? fallback.description,
      images: preview.images
    }
  }
  if (game.source === 'epic') {
    const preview = await fetchEpicPreview(game.name)
    return {
      description: preview.description ?? fallback.description,
      images: preview.images
    }
  }
  if (game.source === 'xbox') {
    const product = game.storeId ? await fetchXboxProduct(game.storeId) : null
    return {
      description: product?.description ?? fallback.description,
      images: product?.images ?? []
    }
  }
  return fallback
}

/** Starts an Xbox app game through its Start-menu style app id. */
function launchXboxGame(launchTarget: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${launchTarget}`], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function pickExecutable(win: BrowserWindow | null): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: 'Select a game executable',
    properties: ['openFile'],
    filters: [
      { name: 'Executables', extensions: ['exe', 'bat', 'cmd', 'lnk'] },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

async function extractIcon(exePath: string, existing?: string): Promise<string | undefined> {
  try {
    const icon = await app.getFileIcon(exePath, { size: 'large' })
    if (icon.isEmpty()) return undefined
    const saved = saveIconFromBuffer(icon.toPNG())
    if (saved && existing) removeIcon(existing)
    return saved
  } catch {
    return undefined
  }
}

export async function addGame(win: BrowserWindow | null): Promise<Game | null> {
  const exePath = await pickExecutable(win)
  if (!exePath) return null

  const name = basename(exePath).replace(/\.[^.]+$/, '')
  const iconFile = await extractIcon(exePath)

  const stored: StoredGame = {
    id: randomUUID(),
    name,
    exePath,
    iconFile,
    addedAt: Date.now()
  }
  writeGames([...readGames(), stored])
  return toGame(stored)
}

export async function chooseGameExecutable(
  win: BrowserWindow | null,
  id: string
): Promise<Game | null> {
  const exePath = await pickExecutable(win)
  if (!exePath) return null

  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  if (game.installed === false) {
    throw new Error('Install this game before attaching an executable.')
  }

  const iconFile = await extractIcon(exePath, game.iconFile)
  game.exePath = exePath
  if (iconFile) game.iconFile = iconFile
  writeGames(games)
  return toGame(game)
}

export async function addGameFromStore(url: string): Promise<Game> {
  const metadata = await fetchStoreMetadata(url)
  const games = readGames()
  const existing = games.find((entry) => entry.storeUrl === metadata.storeUrl)

  let coverFile: string | undefined
  if (metadata.coverBuffer) coverFile = saveCoverFromBuffer(metadata.coverBuffer)

  if (existing) {
    existing.name = metadata.name
    existing.store = metadata.store
    existing.description = metadata.description
    existing.review = metadata.review
    if (coverFile) {
      removeIcon(existing.coverFile)
      existing.coverFile = coverFile
    }
    writeGames(games)
    return toGame(existing)
  }

  const stored: StoredGame = {
    id: randomUUID(),
    name: metadata.name,
    store: metadata.store,
    storeUrl: metadata.storeUrl,
    description: metadata.description,
    review: metadata.review,
    coverFile,
    addedAt: Date.now()
  }
  writeGames([...games, stored])
  return toGame(stored)
}

export async function applyStoreMetadataToGame(id: string, url: string): Promise<Game> {
  const metadata = await fetchStoreMetadata(url)
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')

  let coverFile: string | undefined
  if (metadata.coverBuffer) coverFile = saveCoverFromBuffer(metadata.coverBuffer)

  game.name = metadata.name
  game.store = metadata.store
  game.storeUrl = metadata.storeUrl
  game.description = metadata.description
  game.review = metadata.review
  if (coverFile) {
    removeIcon(game.coverFile)
    game.coverFile = coverFile
  }
  writeGames(games)
  return toGame(game)
}

export function updateGame(id: string, input: GameUpdate): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  if (game.installed === false) {
    throw new Error('Install this game before editing it.')
  }

  if (typeof input.name === 'string') {
    const name = input.name.trim()
    if (!name) throw new Error('Give the game a name.')
    game.name = name
  }
  if (typeof input.description === 'string') {
    game.description = input.description.trim() || undefined
  }
  if (input.coverDataUrl === null) {
    removeIcon(game.coverFile)
    game.coverFile = undefined
  } else if (typeof input.coverDataUrl === 'string') {
    game.coverFile = saveCoverFromDataUrl(input.coverDataUrl, game.coverFile)
  }

  writeGames(games)
  return listGames()
}

const ART_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function fetchSteamHeaderUrl(appId: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=basic`,
      { signal: controller.signal, headers: { 'User-Agent': ART_USER_AGENT } }
    )
    if (!response.ok) return null
    const payload = (await response.json()) as Record<
      string,
      { success?: boolean; data?: { header_image?: string } }
    >
    return payload?.[appId]?.data?.header_image ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchImageBuffer(url: string): Promise<Buffer | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const response = await net.fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': ART_USER_AGENT }
      })
      if (!response.ok) return null
      const buffer = Buffer.from(await response.arrayBuffer())
      return buffer.length > 512 && buffer.length < 20_000_000 ? buffer : null
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return null
  }
}

/**
 * Called when a card's remote art fails to load. Tries LaunchBox's portrait
 * cover first, then the official Steam store header (letterboxed to portrait).
 */
export async function fallbackGameArt(id: string): Promise<Game[]> {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')

  let changed = false
  const launchboxArt = lookupLaunchBoxArt(game.name)
  if (launchboxArt && launchboxArt !== game.imageUrl) {
    game.imageUrl = launchboxArt
    changed = true
  } else if (game.source === 'steam' && game.storeId) {
    const header = await fetchSteamHeaderUrl(game.storeId)
    const buffer = header ? await fetchImageBuffer(header) : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved) {
      if (game.coverFile) removeIcon(game.coverFile)
      game.coverFile = saved
      game.imageUrl = undefined
      changed = true
    }
  }

  if (changed) writeGames(games)
  return games.map(toGame)
}

export function setGameHidden(id: string, hidden: boolean): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  game.hidden = hidden || undefined
  writeGames(games)
  return listGames()
}

export async function installGame(id: string): Promise<void> {
  const game = findGame(id)
  if (game.installed !== false) {
    throw new Error('That game is already installed.')
  }

  if (game.source === 'steam' && game.storeId) {
    await shell.openExternal(`steam://install/${game.storeId}`)
    return
  }
  if (game.source === 'epic' && game.storeId) {
    // Current installs use SandboxID:CatalogID:ArtifactID; older shortcuts still
    // accept a bare AppName, which the filter below preserves when ids are missing.
    const parts = [game.namespaceId, game.itemId, game.storeId]
      .filter((part): part is string => Boolean(part))
      .map((part) => encodeURIComponent(part))
    await shell.openExternal(
      `com.epicgames.launcher://apps/${parts.join('%3A')}?action=installer`
    )
    return
  }
  if (game.source === 'xbox' && game.storeId) {
    // The Store page owns the install entitlement; for Game Pass titles it
    // shows Install and hands the download to the Xbox app.
    const productId = encodeURIComponent(game.storeId)
    try {
      await shell.openExternal(`ms-windows-store://pdp/?ProductId=${productId}`)
    } catch {
      await shell.openExternal(`https://apps.microsoft.com/detail/${productId}`)
    }
    return
  }
  throw new Error('This entry has no store installer.')
}

/**
 * Fills in box art for owned Epic games a few at a time. The store catalog only
 * answers per title, so this runs when the Library opens instead of during scan.
 */
export async function resolveOwnedArt(): Promise<Game[]> {
  const games = readGames()
  const queue = games
    .filter(
      (game) =>
        game.source === 'epic' && game.installed === false && !game.imageUrl && game.name
    )
    .slice(0, 30)
  if (queue.length === 0) return games.map(toGame)

  const deadline = Date.now() + 15000
  let changed = false

  const worker = async (): Promise<void> => {
    while (queue.length > 0 && Date.now() < deadline) {
      const game = queue.shift()
      if (!game) break
      // Epic's catalog doesn't know every owned title (Death Stranding, for
      // example), so fall back to the LaunchBox index before giving up.
      const url = (await resolveEpicArtUrl(game.name)) ?? lookupLaunchBoxArt(game.name)
      if (!url) continue
      game.imageUrl = url
      changed = true
    }
  }

  await Promise.all([worker(), worker(), worker()])
  if (changed) writeGames(games)
  return games.map(toGame)
}

export async function launchGame(id: string): Promise<void> {
  const game = findGame(id)

  // Store entries launch through the client so Steam, Epic, and the Xbox app
  // handle updates, cloud saves, and licensing exactly as they normally would.
  if (game.source === 'steam' && game.storeId) {
    await shell.openExternal(`steam://rungameid/${game.storeId}`)
    return
  }
  if (game.source === 'epic' && game.storeId) {
    await shell.openExternal(
      `com.epicgames.launcher://apps/${encodeURIComponent(game.storeId)}?action=launch&silent=true`
    )
    return
  }
  if (game.source === 'xbox') {
    if (!game.launchTarget) {
      throw new Error('This Xbox game is missing its launch id. Rescan the library.')
    }
    await launchXboxGame(game.launchTarget)
    return
  }
  if (game.source === 'launcher') {
    // GOG/EA/Ubisoft/Battle.net games usually have a store URI; Rockstar and
    // GOG entries fall back to the executable when they don't.
    if (game.launchTarget) {
      try {
        await shell.openExternal(game.launchTarget)
        return
      } catch {
        // The protocol may not be registered; use the executable instead.
      }
    }
    if (game.exePath && fs.existsSync(game.exePath)) {
      if (game.launchArgs && game.launchArgs.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(game.exePath as string, game.launchArgs as string[], {
            detached: true,
            stdio: 'ignore'
          })
          child.once('error', reject)
          child.once('spawn', () => {
            child.unref()
            resolve()
          })
        })
        return
      }
      const error = await shell.openPath(game.exePath)
      if (error) throw new Error(error)
      return
    }
    throw new Error('This launcher entry has no executable. Edit it to attach one.')
  }

  if (!game.exePath) {
    throw new Error('This entry has no executable. Open its store page instead.')
  }
  if (!fs.existsSync(game.exePath)) {
    throw new Error('That executable no longer exists at its saved path.')
  }
  const error = await shell.openPath(game.exePath)
  if (error) throw new Error(error)
}

export async function openGameStore(id: string): Promise<void> {
  const game = findGame(id)
  if (!game.storeUrl) throw new Error('This game has no store link.')
  await shell.openExternal(game.storeUrl)
}

export async function showGameInFolder(id: string): Promise<void> {
  const game = findGame(id)
  // Instances and launcher games live in their install folder, not next to the
  // launcher executable.
  if (game.source === 'launcher' && game.installPath && fs.existsSync(game.installPath)) {
    const error = await shell.openPath(game.installPath)
    if (error) throw new Error(error)
    return
  }
  if (game.exePath) {
    shell.showItemInFolder(game.exePath)
    return
  }
  if (game.installPath && fs.existsSync(game.installPath)) {
    const error = await shell.openPath(game.installPath)
    if (error) throw new Error(error)
  }
}

export function removeGame(id: string): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (game?.source && game.source !== 'manual') {
    throw new Error('Store games can be hidden instead of removed.')
  }
  if (game) {
    removeIcon(game.iconFile)
    removeIcon(game.coverFile)
    // Remember deletions of store entries so the next scan doesn't re-add them.
    if (game.source && game.source !== 'manual' && game.storeId) {
      const settings = getSettings()
      const key = `${game.source}:${game.storeId}`
      if (!settings.ignoredStoreGames.includes(key)) {
        saveSettings({ ...settings, ignoredStoreGames: [...settings.ignoredStoreGames, key] })
      }
    }
  }
  writeGames(games.filter((entry) => entry.id !== id))
  return listGames()
}
