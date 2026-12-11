import { app, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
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
import type { Game, GameUpdate } from '../shared/types'

function findGame(id: string): StoredGame {
  const game = readGames().find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  return game
}

export function listGames(): Game[] {
  return readGames().map(toGame)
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

export async function launchGame(id: string): Promise<void> {
  const game = findGame(id)

  // Store entries launch through the client so Steam/Epic handle updates,
  // cloud saves and DRM exactly as they normally would.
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
