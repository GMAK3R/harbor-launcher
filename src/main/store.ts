import { app, nativeImage, type NativeImage } from 'electron'
import { randomUUID } from 'crypto'
import { join } from 'path'
import fs from 'fs'
import type { Game, Settings, Site, ThemeSettings } from '../shared/types'

export interface StoredFolder {
  id: string
  name: string
  createdAt: number
}

export interface StoredSite {
  id: string
  name: string
  url: string
  iconFile?: string
  folderId?: string
  /** Whether the icon was fetched automatically or uploaded by the user. */
  iconSource?: 'auto' | 'custom'
  routeDownloadsToFdm?: boolean
  createdAt: number
}

export interface StoredGame {
  id: string
  name: string
  exePath?: string
  iconFile?: string
  coverFile?: string
  store?: string
  storeUrl?: string
  description?: string
  review?: string
  source?: 'manual' | 'steam' | 'epic' | 'xbox' | 'launcher'
  storeId?: string
  /** Xbox app launch id (`<package family name>!<application id>`), or a launcher URI. */
  launchTarget?: string
  /** Extra arguments for launcher executables (e.g. Prism --launch <id>). */
  launchArgs?: string[]
  namespaceId?: string
  itemId?: string
  installPath?: string
  installed?: boolean
  imageUrl?: string
  /** Local path or URL the current cover was generated from (launcher art). */
  artSource?: string
  hidden?: boolean
  addedAt: number
}

export const DEFAULT_THEME: ThemeSettings = {
  accent: '#2dd4bf',
  backgroundPath: '',
  backgroundKind: 'none',
  backgroundName: '',
  backgroundSource: '',
  dim: 42,
  blur: 0,
  discordThemePath: '',
  applyDiscordTheme: false,
  discordInjectIntoPages: false,
  discordPalette: null,
  discordArtworkPath: '',
  discordUseArtwork: true
}

export const DEFAULT_SETTINGS: Settings = {
  qbittorrent: { url: '', username: 'admin', password: '' },
  showQbStatus: false,
  iconSize: 64,
  darkSites: true,
  blockAds: true,
  fdmPath: '',
  scanStoresOnLaunch: true,
  steamApiKey: '',
  ignoredStoreGames: [],
  libraryCardSize: 120,
  libraryFilter: 'all',
  libraryQuery: '',
  sidebarWidth: 228,
  theme: DEFAULT_THEME
}

function ensureDir(dir: string): string {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function dataDir(): string {
  return ensureDir(join(app.getPath('userData'), 'data'))
}

function iconsDir(): string {
  return ensureDir(join(dataDir(), 'icons'))
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(join(dataDir(), file), 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(join(dataDir(), file), JSON.stringify(value, null, 2), 'utf8')
}

export function readSites(): StoredSite[] {
  return readJson<StoredSite[]>('sites.json', [])
}

export function writeSites(sites: StoredSite[]): void {
  writeJson('sites.json', sites)
}

export function readFolders(): StoredFolder[] {
  return readJson<StoredFolder[]>('folders.json', [])
}

export function writeFolders(folders: StoredFolder[]): void {
  writeJson('folders.json', folders)
}

export function readGames(): StoredGame[] {
  return readJson<StoredGame[]>('games.json', [])
}

export function writeGames(games: StoredGame[]): void {
  writeJson('games.json', games)
}

export function getSettings(): Settings {
  const stored = readJson<Partial<Settings>>('settings.json', {})
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    qbittorrent: { ...DEFAULT_SETTINGS.qbittorrent, ...(stored.qbittorrent ?? {}) },
    ignoredStoreGames: Array.isArray(stored.ignoredStoreGames) ? stored.ignoredStoreGames : [],
    theme: { ...DEFAULT_SETTINGS.theme, ...((stored.theme as ThemeSettings | undefined) ?? {}) }
  }
}

export function saveSettings(settings: Settings): void {
  writeJson('settings.json', settings)
}

export function iconDataUrl(file?: string): string | undefined {
  if (!file) return undefined
  try {
    const buffer = fs.readFileSync(join(iconsDir(), file))
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return undefined
  }
}

export function saveIconFromDataUrl(dataUrl: string, existing?: string): string {
  return saveImageFromDataUrl(dataUrl, 128, existing)
}

export function saveCoverFromDataUrl(dataUrl: string, existing?: string): string {
  return saveImageFromDataUrl(dataUrl, 420, existing)
}

function saveImageFromDataUrl(dataUrl: string, maxWidth: number, existing?: string): string {
  const match = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error('Unsupported image — use PNG, JPEG, WebP, GIF, or BMP.')
  let image = nativeImage.createFromBuffer(Buffer.from(match[2], 'base64'))
  if (image.isEmpty()) throw new Error('That image could not be read.')
  const { width } = image.getSize()
  if (width > maxWidth) {
    image = image.resize({ width: maxWidth, quality: 'best' })
  }
  const filename = `${randomUUID()}.png`
  fs.writeFileSync(join(iconsDir(), filename), image.toPNG())
  if (existing) removeIcon(existing)
  return filename
}

export function saveIconFromBuffer(buffer: Buffer): string | undefined {
  return saveImageFromBuffer(buffer, 128)
}

/**
 * Covers are shown in 2:3 cards. Portrait art is resized; wide art (Steam
 * headers, banners) is letterboxed onto a portrait canvas so it isn't cropped
 * into a zoomed-in slice.
 */
export function saveCoverFromBuffer(buffer: Buffer): string | undefined {
  let image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return undefined
  const { width, height } = image.getSize()
  if (height > 0 && width / height > 0.9) {
    image = padToPortrait(image, 420, 630)
  } else if (width > 420) {
    image = image.resize({ width: 420, quality: 'best' })
  }
  const filename = `${randomUUID()}.png`
  fs.writeFileSync(join(iconsDir(), filename), image.toPNG())
  return filename
}

/** True when a saved cover is wider than tall (needs re-fetching/padding). */
/** Re-saves an existing wide cover so it gets letterboxed onto a portrait card. */
export function repadCover(file?: string): string | undefined {
  if (!file) return undefined
  try {
    const buffer = fs.readFileSync(join(iconsDir(), file))
    return saveCoverFromBuffer(buffer)
  } catch {
    return undefined
  }
}

export function isWideCover(file?: string): boolean {
  if (!file) return false
  try {
    const image = nativeImage.createFromPath(join(iconsDir(), file))
    if (image.isEmpty()) return false
    const { width, height } = image.getSize()
    return height > 0 && width / height > 1.05
  } catch {
    return false
  }
}

function padToPortrait(image: NativeImage, targetWidth: number, targetHeight: number): NativeImage {
  let scaled = image
  if (scaled.getSize().width > targetWidth) {
    scaled = scaled.resize({ width: targetWidth, quality: 'best' })
  }
  if (scaled.getSize().height > targetHeight) {
    scaled = scaled.resize({ height: targetHeight, quality: 'best' })
  }
  const size = scaled.getSize()
  // BGRA buffer filled with the app's panel colour (#0d141c).
  const canvas = Buffer.alloc(targetWidth * targetHeight * 4)
  for (let index = 0; index < canvas.length; index += 4) {
    canvas[index] = 0x1c
    canvas[index + 1] = 0x14
    canvas[index + 2] = 0x0d
    canvas[index + 3] = 0xff
  }
  const offsetX = Math.floor((targetWidth - size.width) / 2)
  const offsetY = Math.floor((targetHeight - size.height) / 2)
  const bitmap = scaled.toBitmap()
  const rowBytes = size.width * 4
  for (let row = 0; row < size.height; row += 1) {
    bitmap.copy(
      canvas,
      ((offsetY + row) * targetWidth + offsetX) * 4,
      row * rowBytes,
      (row + 1) * rowBytes
    )
  }
  return nativeImage.createFromBitmap(canvas, { width: targetWidth, height: targetHeight })
}

function saveImageFromBuffer(buffer: Buffer, maxWidth: number): string | undefined {
  let image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return undefined
  const { width } = image.getSize()
  if (width > maxWidth) {
    image = image.resize({ width: maxWidth, quality: 'best' })
  }
  const filename = `${randomUUID()}.png`
  fs.writeFileSync(join(iconsDir(), filename), image.toPNG())
  return filename
}

export function removeIcon(file?: string): void {
  if (!file) return
  try {
    fs.unlinkSync(join(iconsDir(), file))
  } catch {
    // Icon may already be gone.
  }
}

export function toSite(stored: StoredSite): Site {
  return {
    id: stored.id,
    name: stored.name,
    url: stored.url,
    folderId: stored.folderId,
    createdAt: stored.createdAt,
    icon: iconDataUrl(stored.iconFile),
    routeDownloadsToFdm: stored.routeDownloadsToFdm === true
  }
}

export function toGame(stored: StoredGame): Game {
  return {
    id: stored.id,
    name: stored.name,
    exePath: stored.exePath,
    addedAt: stored.addedAt,
    icon: iconDataUrl(stored.iconFile),
    cover: iconDataUrl(stored.coverFile),
    store: stored.store,
    storeUrl: stored.storeUrl,
    description: stored.description,
    review: stored.review,
    source: stored.source,
    storeId: stored.storeId,
    launchTarget: stored.launchTarget,
    launchArgs: stored.launchArgs,
    namespaceId: stored.namespaceId,
    itemId: stored.itemId,
    installPath: stored.installPath,
    installed: stored.installed,
    imageUrl: stored.imageUrl,
    hidden: stored.hidden
  }
}
