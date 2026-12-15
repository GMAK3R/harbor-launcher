import { app, dialog, net, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import { basename } from 'path'
import fs from 'fs'
import {
  COVER_VERSION,
  getSettings,
  saveSettings,
  readGames,
  writeGames,
  saveIconFromBuffer,
  saveCoverFromBuffer,
  saveCoverFromDataUrl,
  removeIcon,
  toGame,
  recomposeCover,
  isCurrentCover,
  isWideArt,
  type StoredGame
} from './store'
import { fetchStoreMetadata } from './stores'
import { resolveKind, setKindOverride } from './game-types'
import { resolveEpicArtUrl, steamCapsuleUrls } from './store-scan'
import { lookupLaunchBoxArt } from './launchbox'
import { fetchEpicPreview, fetchSteamPreview } from './previews'
import { fetchXboxProduct } from './xbox'
import { igdbCoverUrl, lookupIgdb } from './igdb'
import { isLookupEligible } from './titles'
import { steamGridDbCoverUrl } from './steamgriddb'
import { registerAmbientGames, startPlaySession } from './playtime'
import type {
  Game,
  GameKind,
  GameMeta,
  GameMetaRefresh,
  GamePreview,
  GameUpdate
} from '../shared/types'

/** Resolves to null instead of hanging when a lookup runs long. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function findGame(id: string): StoredGame {
  const game = readGames().find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  return game
}

export function listGames(): Game[] {
  const stored = readGames()
  // Keep the background watcher in step with the library, so games started
  // outside Harbor are recognised without a restart.
  registerAmbientGames(stored)
  return stored.map(toGame)
}

/**
 * Preview media and description for the Library's detail sheet. IGDB supplies
 * the summary, genres, companies, release date, rating and screenshots for
 * every game — including Steam, Epic, Xbox and hand-added entries — and the
 * store the game came from fills in whatever IGDB does not have.
 */
export async function getGamePreview(id: string): Promise<GamePreview> {
  const game = findGame(id)

  let storeDescription: string | null = null
  let storeImages: string[] = []
  if (game.source === 'steam' && game.storeId) {
    const preview = await fetchSteamPreview(game.storeId)
    storeDescription = preview.description
    storeImages = preview.images
  } else if (game.source === 'epic') {
    const preview = await fetchEpicPreview(game.name)
    storeDescription = preview.description
    storeImages = preview.images
  } else if (game.source === 'xbox') {
    const product = game.storeId ? await fetchXboxProduct(game.storeId) : null
    storeDescription = product?.description ?? null
    storeImages = product?.images ?? []
  }

  const meta = isLookupEligible(game.store) ? await lookupIgdb(game.name) : null

  const images: string[] = []
  const push = (url?: string | null): void => {
    if (!url || !/^https?:/i.test(url) || images.includes(url)) return
    images.push(url)
  }
  for (const url of meta?.screenshots ?? []) push(url)
  for (const url of storeImages) push(url)
  push(meta?.coverUrl)

  return {
    description: meta?.summary ?? storeDescription ?? game.description ?? null,
    images: images.slice(0, 10),
    meta
  }
}

/** Re-reads IGDB for one game and applies its box art and description. */
export async function refreshGameMetadata(id: string): Promise<GameMetaRefresh> {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')

  const meta: GameMeta | null = isLookupEligible(game.store)
    ? await lookupIgdb(game.name, { force: true })
    : null

  if (meta?.summary) game.description = meta.summary

  // IGDB's cover first; SteamGridDB covers the games IGDB has no art for.
  let cover: string | null = null
  if (isLookupEligible(game.store)) {
    cover = meta?.coverUrl ?? (await steamGridDbCoverUrl(game.name))
  }
  let coverWritten = false
  if (cover) {
    const buffer = await fetchImageBuffer(cover)
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      if (game.coverFile) removeIcon(game.coverFile)
      game.coverFile = saved
      game.coverVersion = COVER_VERSION
      game.coverWide = isWideArt(buffer) || undefined
      game.artSource = cover
      game.imageUrl = undefined
      coverWritten = true
    }
  }
  if (meta || coverWritten) writeGames(games)

  const settings = getSettings()
  return {
    meta,
    cover: coverWritten,
    game: toGame(game),
    configured: Boolean(settings.igdbClientId?.trim() && settings.igdbClientSecret?.trim())
  }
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

  const games = readGames()
  const stored: StoredGame = {
    id: randomUUID(),
    name,
    exePath,
    iconFile,
    // New hand-added entries land at the end of the custom order.
    manualOrder: nextManualOrder(games),
    addedAt: Date.now()
  }
  writeGames([...games, stored])

  // A hand-added entry has no store page, so IGDB is the only source of box
  // art and a description. Both are bounded so a slow lookup cannot hang the
  // file dialog's follow-up; anything missed can be refreshed from the card's
  // context menu later.
  const meta = await withTimeout(lookupIgdb(name), 6000)
  if (meta) {
    const buffer = meta.coverUrl
      ? await withTimeout(fetchImageBuffer(meta.coverUrl), 6000)
      : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      if (stored.coverFile) removeIcon(stored.coverFile)
      stored.coverFile = saved
      stored.coverVersion = COVER_VERSION
      stored.coverWide = isWideArt(buffer) || undefined
      stored.artSource = meta.coverUrl ?? undefined
    }
    if (meta.summary) stored.description = meta.summary
    writeGames(readGames().map((entry) => (entry.id === stored.id ? stored : entry)))
  }

  // No IGDB cover (or no IGDB at all): SteamGridDB carries the art for games
  // that never shipped on a store with its own API.
  if (!stored.coverFile) {
    const grid = await withTimeout(steamGridDbCoverUrl(name), 6000)
    const buffer = grid ? await withTimeout(fetchImageBuffer(grid), 6000) : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      stored.coverFile = saved
      stored.coverVersion = COVER_VERSION
      stored.coverWide = isWideArt(buffer) || undefined
      stored.artSource = grid ?? undefined
      writeGames(readGames().map((entry) => (entry.id === stored.id ? stored : entry)))
    }
  }

  return toGame(stored)
}

function isManualEntry(game: StoredGame): boolean {
  return !game.source || game.source === 'manual'
}

function nextManualOrder(games: StoredGame[]): number {
  let highest = -1
  for (const game of games) {
    if (isManualEntry(game) && typeof game.manualOrder === 'number') {
      highest = Math.max(highest, game.manualOrder)
    }
  }
  return highest + 1
}

/**
 * Applies a drag order to the hand-added (Exe) entries. Games that never had a
 * position are seeded from their current order first, so a drag never shuffles
 * unrelated cards.
 */
export function reorderManualGames(ids: string[]): Game[] {
  const games = readGames()
  const manual = games.filter(isManualEntry)
  const byId = new Map(manual.map((game) => [game.id, game]))

  // Seed any entry missing an order, keeping the order they already display in.
  let next = nextManualOrder(games)
  for (const game of manual) {
    if (typeof game.manualOrder !== 'number') game.manualOrder = next++
  }

  let position = 0
  for (const id of ids) {
    const game = byId.get(id)
    if (!game) continue
    game.manualOrder = position
    position += 1
  }

  writeGames(games)
  return listGames()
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

  const wide = metadata.coverBuffer ? isWideArt(metadata.coverBuffer) : false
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
      existing.coverVersion = COVER_VERSION
      existing.coverWide = wide || undefined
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
    coverVersion: coverFile ? COVER_VERSION : undefined,
    coverWide: wide || undefined,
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

  const wide = metadata.coverBuffer ? isWideArt(metadata.coverBuffer) : false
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
    game.coverVersion = COVER_VERSION
    game.coverWide = wide || undefined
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
  if (input.discordArt === 'auto' || input.discordArt === 'custom') {
    game.discordArt = input.discordArt
  }
  if (input.coverDataUrl === null) {
    removeIcon(game.coverFile)
    game.coverFile = undefined
    game.coverVersion = undefined
  } else if (typeof input.coverDataUrl === 'string') {
    game.coverFile = saveCoverFromDataUrl(input.coverDataUrl, game.coverFile)
    game.coverVersion = COVER_VERSION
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
 * Called when a card's remote art fails to load. Tries IGDB's portrait cover
 * first, then LaunchBox, then the official Steam store header.
 */
export async function fallbackGameArt(id: string): Promise<Game[]> {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')

  let changed = false
  if (isLookupEligible(game.store)) {
    const igdbArt = await igdbCoverUrl(game.name)
    const buffer = igdbArt ? await fetchImageBuffer(igdbArt) : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      if (game.coverFile) removeIcon(game.coverFile)
      game.coverFile = saved
      game.coverVersion = COVER_VERSION
      game.coverWide = isWideArt(buffer) || undefined
      game.artSource = igdbArt ?? undefined
      game.imageUrl = undefined
      changed = true
    }
  }

  if (!changed && isLookupEligible(game.store)) {
    const grid = await steamGridDbCoverUrl(game.name)
    const buffer = grid ? await fetchImageBuffer(grid) : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      if (game.coverFile) removeIcon(game.coverFile)
      game.coverFile = saved
      game.coverVersion = COVER_VERSION
      game.coverWide = isWideArt(buffer) || undefined
      game.artSource = grid ?? undefined
      game.imageUrl = undefined
      changed = true
    }
  }

  const launchboxArt = lookupLaunchBoxArt(game.name)
  if (!changed && launchboxArt && launchboxArt !== game.imageUrl) {
    game.imageUrl = launchboxArt
    changed = true
  } else if (!changed && game.source === 'steam' && game.storeId) {
    const header = await fetchSteamHeaderUrl(game.storeId)
    const buffer = header ? await fetchImageBuffer(header) : null
    const saved = buffer ? saveCoverFromBuffer(buffer) : undefined
    if (saved && buffer) {
      if (game.coverFile) removeIcon(game.coverFile)
      game.coverFile = saved
      game.coverVersion = COVER_VERSION
      game.coverWide = isWideArt(buffer) || undefined
      game.imageUrl = undefined
      changed = true
    }
  }

  if (changed) writeGames(games)
  return games.map(toGame)
}

/** Reads launcher art from disk or the web, whichever `artSource` points at. */
async function readArtSourceBuffer(source: string): Promise<Buffer | null> {
  if (/^https?:/i.test(source)) return fetchImageBuffer(source)
  try {
    return fs.existsSync(source) ? fs.readFileSync(source) : null
  } catch {
    return null
  }
}

/**
 * Rebuilds one game's card art with the current compositor. Official sources
 * win (launcher art, store art, Steam capsule), then IGDB's portrait cover,
 * then LaunchBox, and the cached file is re-cropped as a last resort. Returns
 * true when a new cover was written.
 */
async function rebuildCoverArt(game: StoredGame, force = false): Promise<boolean> {
  const previous = game.coverFile
  const fromSource = game.artSource ? await readArtSourceBuffer(game.artSource) : null
  if (fromSource) {
    const saved = saveCoverFromBuffer(fromSource)
    if (saved) {
      if (previous) removeIcon(previous)
      game.coverFile = saved
      game.coverVersion = COVER_VERSION
      game.coverWide = isWideArt(fromSource) || undefined
      return true
    }
  }

  // A single explicit refit always looks for newer art; a library-wide repair
  // only spends network calls on cards that are missing or came from landscape
  // art, so a few hundred installed games don't each re-download a capsule.
  if (!previous) return false
  if (!force && isCurrentCover(previous) && !game.coverWide) return false

  let buffer: Buffer | null = null
  if (game.imageUrl) buffer = await fetchImageBuffer(game.imageUrl)
  if (!buffer && game.source === 'steam' && game.storeId) {
    for (const url of steamCapsuleUrls(game.storeId)) {
      buffer = await fetchImageBuffer(url)
      if (buffer) break
    }
  }
  if (!buffer && isLookupEligible(game.store)) {
    const igdb = await igdbCoverUrl(game.name)
    if (igdb) buffer = await fetchImageBuffer(igdb)
  }
  if (!buffer && isLookupEligible(game.store)) {
    const grid = await steamGridDbCoverUrl(game.name)
    if (grid) buffer = await fetchImageBuffer(grid)
  }
  if (!buffer) {
    const launchbox = lookupLaunchBoxArt(game.name)
    if (launchbox) buffer = await fetchImageBuffer(launchbox)
  }

  const saved = buffer
    ? saveCoverFromBuffer(buffer)
    : previous
      ? recomposeCover(previous)
      : undefined
  if (!saved) return false
  if (previous) removeIcon(previous)
  game.coverFile = saved
  game.coverVersion = COVER_VERSION
  game.coverWide = buffer ? isWideArt(buffer) || undefined : undefined
  return true
}

/** Refits one game's box art, or every game when `id` is omitted. */
export async function repairCoverArt(id?: string): Promise<{
  repaired: number
  games: Game[]
}> {
  const games = readGames()
  const targets = id ? games.filter((game) => game.id === id) : games
  if (id && targets.length === 0) throw new Error('Game not found.')

  let repaired = 0
  for (const game of targets) {
    try {
      if (await rebuildCoverArt(game, Boolean(id))) repaired += 1
    } catch {
      // One unreadable cover shouldn't stop the rest of the library.
    }
  }
  if (repaired > 0) writeGames(games)
  return { repaired, games: games.map(toGame) }
}

/** Applies a content type picked by hand; null restores detection. */
export function setGameKind(id: string, kind: GameKind | null): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  const source = game.source ?? 'manual'
  setKindOverride(source, game.storeId, kind)
  if (kind) {
    game.kind = kind
    game.kindManual = true
  } else {
    game.kindManual = undefined
    game.kind = resolveKind(source, game.storeId, game.name)
  }
  writeGames(games)
  return listGames()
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
      // example), so fall back to IGDB's portrait cover, then LaunchBox.
      const url =
        (await resolveEpicArtUrl(game.name)) ??
        (await igdbCoverUrl(game.name)) ??
        (await steamGridDbCoverUrl(game.name)) ??
        lookupLaunchBoxArt(game.name)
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
  if (game.installed === false) throw new Error('Install this game before playing it.')
  await startGame(game)
  // Count time from the moment the client actually takes over. Steam games are
  // also counted by Steam itself; the two are merged when the Library reads them.
  startPlaySession(game)
}

async function startGame(game: StoredGame): Promise<void> {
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
