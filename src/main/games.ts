import { app, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { randomUUID } from 'crypto'
import { basename } from 'path'
import fs from 'fs'
import {
  readGames,
  writeGames,
  saveIconFromBuffer,
  saveCoverFromBuffer,
  removeIcon,
  toGame,
  type StoredGame
} from './store'
import { fetchStoreMetadata } from './stores'
import type { Game } from '../shared/types'

function findGame(id: string): StoredGame {
  const game = readGames().find((entry) => entry.id === id)
  if (!game) throw new Error('Game not found.')
  return game
}

export function listGames(): Game[] {
  return readGames().map(toGame)
}

export async function addGame(win: BrowserWindow | null): Promise<Game | null> {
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

  const exePath = result.filePaths[0]
  const name = basename(exePath).replace(/\.[^.]+$/, '')
  let iconFile: string | undefined
  try {
    const icon = await app.getFileIcon(exePath, { size: 'large' })
    if (!icon.isEmpty()) iconFile = saveIconFromBuffer(icon.toPNG())
  } catch {
    // The icon is optional.
  }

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

export async function launchGame(id: string): Promise<void> {
  const game = findGame(id)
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

export function showGameInFolder(id: string): void {
  const game = findGame(id)
  if (!game.exePath) return
  shell.showItemInFolder(game.exePath)
}

export function removeGame(id: string): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (game) {
    removeIcon(game.iconFile)
    removeIcon(game.coverFile)
  }
  writeGames(games.filter((entry) => entry.id !== id))
  return listGames()
}
