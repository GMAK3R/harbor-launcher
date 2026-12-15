import { app, nativeImage } from 'electron'
import { randomUUID } from 'crypto'
import { join } from 'path'
import fs from 'fs'
import { composeCover, COVER_VERSION, isCardCover } from './cover-art'
import { playtimeInfo } from './playtime'
import type { Game, GameKind, Settings, Site, ThemeSettings } from '../shared/types'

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
  /** Resolved content type (game, demo, tool, server, soundtrack). */
  kind?: GameKind
  /** True when the type was chosen by hand and should survive rescans. */
  kindManual?: boolean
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
  /** Cover pipeline version the cached card art was built with. */
  coverVersion?: number
  /** The cached cover came from landscape art, so better box art may exist. */
  coverWide?: boolean
  hidden?: boolean
  /** Discord card image: the game's own box art, or the custom image. */
  discordArt?: 'auto' | 'custom'
  /** Position among hand-added entries, set by dragging in the Library. */
  manualOrder?: number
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
  igdbMetadata: true,
  igdbClientId: '',
  igdbClientSecret: '',
  steamGridDbKey: '',
  ignoredStoreGames: [],
  libraryCardSize: 120,
  libraryFilter: 'all',
  libraryQuery: '',
  librarySort: 'default',
  discordRichPresence: true,
  discordCustomArt: '',
  discordLauncherArt: '',
  discordClientId: '',
  sidebarWidth: 228,
  sidebarOrder: ['sites', 'library', 'themes', 'downloads', 'settings'],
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
  const match = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error('Unsupported image — use PNG, JPEG, WebP, GIF, or BMP.')
  const png = composeCover(Buffer.from(match[2], 'base64'))
  if (!png) throw new Error('That image could not be read.')
  const filename = `${randomUUID()}.png`
  fs.writeFileSync(join(iconsDir(), filename), png)
  if (existing) removeIcon(existing)
  return filename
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
 * Covers always land as 420x630 box art: portrait art is scaled to fill and
 * cropped, while square or wide art keeps its whole frame on a blurred wash of
 * itself. See cover-art.ts.
 */
export function saveCoverFromBuffer(buffer: Buffer): string | undefined {
  const png = composeCover(buffer)
  if (!png) return undefined
  const filename = `${randomUUID()}.png`
  fs.writeFileSync(join(iconsDir(), filename), png)
  return filename
}

/** Rebuilds a cached cover with the current compositor (same source pixels). */
export function recomposeCover(file?: string): string | undefined {
  if (!file) return undefined
  try {
    return saveCoverFromBuffer(fs.readFileSync(join(iconsDir(), file)))
  } catch {
    return undefined
  }
}

/** True when the source artwork is landscape (store headers and banners). */
export function isWideArt(buffer: Buffer): boolean {
  const image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return false
  const { width, height } = image.getSize()
  return height > 0 && width / height > 1.15
}

/** True when a cached cover is already a 2:3 card built by this pipeline. */
export function isCurrentCover(file?: string): boolean {
  if (!file) return false
  try {
    return isCardCover(fs.readFileSync(join(iconsDir(), file)))
  } catch {
    return false
  }
}

export { COVER_VERSION }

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
  const playtime = playtimeInfo(stored)
  return {
    id: stored.id,
    name: stored.name,
    kind: stored.kind,
    kindManual: stored.kindManual,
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
    hidden: stored.hidden,
    discordArt: stored.discordArt,
    manualOrder: stored.manualOrder,
    playtime: playtime.total > 0 ? playtime.total : undefined,
    playtimeSource: playtime.source,
    lastPlayedAt: playtime.lastPlayedAt
  }
}
