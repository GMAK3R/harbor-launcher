import { app, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { randomUUID } from 'crypto'
import { basename } from 'path'
import fs from 'fs'
import {
  readGames,
  writeGames,
  saveIconFromBuffer,
  removeIcon,
  toGame,
  type StoredGame
} from './store'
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

export async function launchGame(id: string): Promise<void> {
  const game = findGame(id)
  if (!fs.existsSync(game.exePath)) {
    throw new Error('That executable no longer exists at its saved path.')
  }
  const error = await shell.openPath(game.exePath)
  if (error) throw new Error(error)
}

export function showGameInFolder(id: string): void {
  shell.showItemInFolder(findGame(id).exePath)
}

export function removeGame(id: string): Game[] {
  const games = readGames()
  const game = games.find((entry) => entry.id === id)
  if (game) removeIcon(game.iconFile)
  writeGames(games.filter((entry) => entry.id !== id))
  return listGames()
}
