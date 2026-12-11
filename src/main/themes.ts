import { app, BrowserWindow, dialog, net, shell, type OpenDialogOptions } from 'electron'
import { spawn } from 'child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { basename, dirname, extname, join, normalize, resolve, sep } from 'path'
import type {
  DiscordPalette,
  DiscordThemeFolder,
  DiscordThemeInfo,
  DiscordThemeItem,
  ThemeInstallResult,
  ThemeSettings,
  ThemeState,
  ThemeUpdate,
  ThemeWallpaper,
  WallpaperEngineInfo,
  WallpaperEngineItem
} from '../shared/types'
import { dataDir, getSettings, saveSettings } from './store'
import { registerMediaDirectory, registerMediaFile } from './media'
import { refreshDiscordTheme } from './browser'
import { bundleDiscordTheme, extractPalette, resolveDiscordArtwork } from './discord-css'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])
const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm', '.ogv', '.ogg', '.mov'])

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

function normaliseAccent(value: string): string | null {
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}

function uniqueFilePath(directory: string, filename: string): string {
  let candidate = join(directory, filename)
  if (!existsSync(candidate)) return candidate
  const extension = extname(filename)
  const base = filename.slice(0, filename.length - extension.length)
  for (let index = 1; index < 1000; index += 1) {
    candidate = join(directory, `${base} (${index})${extension}`)
    if (!existsSync(candidate)) return candidate
  }
  return join(directory, `${base}-${Date.now()}${extension}`)
}

interface DiscordAssets {
  palette: DiscordPalette | null
  artworkPath: string | null
}

interface AssetCacheEntry {
  path: string
  mtimeMs: number
  assets: DiscordAssets
}

const EMPTY_ASSETS: DiscordAssets = { palette: null, artworkPath: null }

let assetCache: AssetCacheEntry | null = null

function cachedAssets(themePath: string): DiscordAssets | null {
  if (!themePath) return null
  try {
    const mtimeMs = statSync(themePath).mtimeMs
    if (assetCache?.path === themePath && assetCache.mtimeMs === mtimeMs) {
      return assetCache.assets
    }
  } catch {
    return null
  }
  return null
}

/**
 * Reads a Discord theme (following its `@import`s) and caches both the palette
 * it defines and the artwork it points at. Remote imports mean this has to be
 * async, so callers prime the cache before a theme state is read rather than
 * blocking on every render.
 */
async function ensureAssets(themePath: string): Promise<DiscordAssets> {
  let mtimeMs: number
  try {
    mtimeMs = statSync(themePath).mtimeMs
  } catch {
    return EMPTY_ASSETS
  }
  if (assetCache?.path === themePath && assetCache.mtimeMs === mtimeMs) {
    return assetCache.assets
  }
  const css = await bundleDiscordTheme(themePath)
  const palette = css ? extractPalette(css) : null
  const artworkPath = css
    ? await resolveDiscordArtwork(css, join(dataDir(), 'discord-artwork'))
    : null
  const assets: DiscordAssets = { palette, artworkPath }
  assetCache = { path: themePath, mtimeMs, assets }
  return assets
}

/**
 * Warms the palette cache on startup without blocking window creation, and
 * refreshes the cached copy when the theme file (or its remote imports) changed.
 */
export async function primeDiscordTheme(): Promise<void> {
  const theme = getSettings().theme
  if (!theme.applyDiscordTheme || !theme.discordThemePath) return
  const before = cachedAssets(theme.discordThemePath)
  const assets = await ensureAssets(theme.discordThemePath)
  if (!assets.palette && !assets.artworkPath) return
  const changed =
    JSON.stringify(assets.palette) !== JSON.stringify(theme.discordPalette) ||
    (assets.artworkPath ?? '') !== theme.discordArtworkPath
  if (changed) {
    saveSettings({
      ...getSettings(),
      theme: {
        ...getSettings().theme,
        discordPalette: assets.palette,
        discordArtworkPath: assets.artworkPath ?? ''
      }
    })
  }
  if (changed || !before) broadcastTheme()
}

export function getThemeState(): ThemeState {
  const theme = getSettings().theme
  let backgroundUrl: string | null = null
  if (theme.backgroundPath && existsSync(theme.backgroundPath)) {
    backgroundUrl =
      theme.backgroundKind === 'web'
        ? registerMediaDirectory(
            dirname(theme.backgroundPath),
            basename(theme.backgroundPath)
          )
        : registerMediaFile(theme.backgroundPath)
  }
  const assets =
    theme.applyDiscordTheme && theme.discordThemePath
      ? cachedAssets(theme.discordThemePath)
      : null
  const discordPalette = theme.applyDiscordTheme
    ? assets?.palette ?? theme.discordPalette
    : null
  const artworkPath = assets?.artworkPath ?? theme.discordArtworkPath
  const discordArtworkUrl =
    theme.applyDiscordTheme && theme.discordUseArtwork && artworkPath && existsSync(artworkPath)
      ? registerMediaFile(artworkPath)
      : null
  return { ...theme, backgroundUrl, discordPalette, discordArtworkUrl }
}

function broadcastTheme(): ThemeState {
  const state = getThemeState()
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('themes:changed', state)
  }
  return state
}

function writeTheme(theme: ThemeSettings): ThemeState {
  const settings = getSettings()
  saveSettings({ ...settings, theme })
  return broadcastTheme()
}

export async function updateTheme(patch: ThemeUpdate): Promise<ThemeState> {
  const theme: ThemeSettings = { ...getSettings().theme }
  if (typeof patch.accent === 'string') {
    const accent = normaliseAccent(patch.accent)
    if (accent) theme.accent = accent
  }
  if (typeof patch.dim === 'number') theme.dim = clamp(patch.dim, 0, 90)
  if (typeof patch.blur === 'number') theme.blur = clamp(patch.blur, 0, 30)
  if (typeof patch.applyDiscordTheme === 'boolean') {
    theme.applyDiscordTheme = patch.applyDiscordTheme && Boolean(theme.discordThemePath)
    if (theme.applyDiscordTheme && theme.discordThemePath) {
      const assets = await ensureAssets(theme.discordThemePath)
      theme.discordPalette = assets.palette ?? theme.discordPalette
      theme.discordArtworkPath = assets.artworkPath ?? theme.discordArtworkPath
    }
  }
  if (typeof patch.discordInjectIntoPages === 'boolean') {
    theme.discordInjectIntoPages =
      patch.discordInjectIntoPages && Boolean(theme.discordThemePath)
  }
  if (typeof patch.discordUseArtwork === 'boolean') {
    theme.discordUseArtwork = patch.discordUseArtwork && Boolean(theme.discordArtworkPath)
  }
  const state = writeTheme(theme)
  refreshDiscordTheme()
  return state
}

export async function chooseThemeBackground(win: BrowserWindow | null): Promise<ThemeState | null> {
  const options: OpenDialogOptions = {
    title: 'Choose a wallpaper',
    properties: ['openFile'],
    filters: [
      {
        name: 'Images and videos',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov']
      }
    ]
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null

  const filePath = result.filePaths[0]
  const extension = extname(filePath).toLowerCase()
  const kind = VIDEO_EXTENSIONS.has(extension)
    ? 'video'
    : IMAGE_EXTENSIONS.has(extension)
      ? 'image'
      : null
  if (!kind) throw new Error('Choose an image or video file.')

  const theme: ThemeSettings = {
    ...getSettings().theme,
    backgroundPath: filePath,
    backgroundKind: kind,
    backgroundName: basename(filePath),
    backgroundSource: 'file'
  }
  return writeTheme(theme)
}

export function clearThemeBackground(): ThemeState {
  return writeTheme({
    ...getSettings().theme,
    backgroundPath: '',
    backgroundKind: 'none',
    backgroundName: '',
    backgroundSource: ''
  })
}

function steamRoots(): string[] {
  const roots = new Set<string>()
  const add = (value: string): void => {
    roots.add(normalize(value))
  }

  for (const base of [
    process.env['ProgramFiles(x86)'],
    process.env.ProgramFiles,
    process.env.ProgramW6432,
    'C:\\Program Files (x86)',
    'C:\\Program Files'
  ]) {
    if (base) add(join(base, 'Steam'))
  }

  for (const root of [...roots]) {
    const vdf = join(root, 'steamapps', 'libraryfolders.vdf')
    if (!existsSync(vdf)) continue
    try {
      const text = readFileSync(vdf, 'utf8')
      for (const match of text.matchAll(/"path"\s+"((?:\\.|[^"])*)"/g)) {
        add(match[1].replace(/\\\\/g, '\\'))
      }
    } catch {
      // Ignore malformed Steam library files.
    }
  }

  return [...roots].filter((root) => existsSync(root))
}

interface WallpaperProject {
  title?: string
  type?: string
  file?: string
  preview?: string
}

let wallpaperCache: { at: number; info: WallpaperEngineInfo } | null = null

export function getWallpaperEngine(force = false): WallpaperEngineInfo {
  if (!force && wallpaperCache && Date.now() - wallpaperCache.at < 60000) {
    return wallpaperCache.info
  }

  let enginePath: string | null = null
  const wallpapers: WallpaperEngineItem[] = []

  for (const root of steamRoots()) {
    if (!enginePath) {
      for (const executable of ['wallpaper64.exe', 'wallpaper32.exe']) {
        const candidate = join(root, 'steamapps', 'common', 'wallpaper_engine', executable)
        if (existsSync(candidate)) {
          enginePath = candidate
          break
        }
      }
    }

    const workshop = join(root, 'steamapps', 'workshop', 'content', '431960')
    if (!existsSync(workshop)) continue

    let entries
    try {
      entries = readdirSync(workshop, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const projectPath = join(workshop, entry.name, 'project.json')
      if (!existsSync(projectPath)) continue

      let project: WallpaperProject
      try {
        project = JSON.parse(readFileSync(projectPath, 'utf8')) as WallpaperProject
      } catch {
        continue
      }

      const folder = dirname(projectPath)
      const type = String(project.type ?? 'unknown').toLowerCase()
      const file = typeof project.file === 'string' ? join(folder, project.file) : ''
      const webEntry =
        type === 'web'
          ? typeof project.file === 'string' && project.file.trim()
            ? project.file
            : 'index.html'
          : ''
      const webEntryPath = webEntry ? join(folder, webEntry) : ''
      const web = type === 'web' && Boolean(webEntryPath) && existsSync(webEntryPath)
      const video =
        type === 'video' &&
        Boolean(file) &&
        existsSync(file) &&
        VIDEO_EXTENSIONS.has(extname(file).toLowerCase())

      const previewCandidates = [
        project.preview ? join(folder, project.preview) : '',
        join(folder, 'preview.jpg'),
        join(folder, 'preview.gif'),
        join(folder, 'preview.png'),
        join(folder, 'preview.webp')
      ].filter(Boolean)
      const preview = previewCandidates.find((candidate) => existsSync(candidate))

      wallpapers.push({
        id: entry.name,
        title: project.title?.trim() || entry.name,
        type: type === 'unknown' ? 'other' : type,
        supported: video || web,
        previewUrl: preview ? registerMediaFile(preview) : null,
        mediaUrl: web
          ? registerMediaDirectory(folder, webEntry)
          : video
            ? registerMediaFile(file)
            : null,
        mediaPath: web ? webEntryPath : video ? file : null,
        projectPath,
        folder
      })
    }
  }

  wallpapers.sort((a, b) => a.title.localeCompare(b.title))
  const info: WallpaperEngineInfo = {
    installed: Boolean(enginePath),
    enginePath,
    wallpapers
  }
  wallpaperCache = { at: Date.now(), info }
  return info
}

export function applyWallpaperEngine(projectPath: string): ThemeState {
  let info = getWallpaperEngine(false)
  let item = info.wallpapers.find(
    (wallpaper) => resolve(wallpaper.projectPath) === resolve(projectPath)
  )
  if (!item) {
    info = getWallpaperEngine(true)
    item = info.wallpapers.find(
      (wallpaper) => resolve(wallpaper.projectPath) === resolve(projectPath)
    )
  }
  if (!item) throw new Error('Wallpaper not found in the Wallpaper Engine library.')
  if (!item.supported || !item.mediaUrl) {
    throw new Error(
      'This wallpaper type cannot be rendered inside Harbor. Use Open Wallpaper Engine instead.'
    )
  }

  let project: WallpaperProject
  try {
    project = JSON.parse(readFileSync(item.projectPath, 'utf8')) as WallpaperProject
  } catch {
    throw new Error('Could not read that Wallpaper Engine project.')
  }

  const type = String(project.type ?? '').toLowerCase()
  if (type === 'web') {
    const entry = project.file?.trim() || 'index.html'
    const entryPath = join(item.folder, entry)
    if (!existsSync(entryPath)) throw new Error('The web wallpaper entry file is missing.')
    return writeTheme({
      ...getSettings().theme,
      backgroundPath: entryPath,
      backgroundKind: 'web',
      backgroundName: item.title,
      backgroundSource: 'Wallpaper Engine'
    })
  }

  if (type !== 'video' || !project.file) {
    throw new Error('Scene and application wallpapers run only in Wallpaper Engine.')
  }

  const filePath = join(item.folder, project.file)
  if (!existsSync(filePath)) throw new Error('The wallpaper video file is missing.')

  return writeTheme({
    ...getSettings().theme,
    backgroundPath: filePath,
    backgroundKind: 'video',
    backgroundName: item.title,
    backgroundSource: 'Wallpaper Engine'
  })
}

export async function openWallpaperEngine(): Promise<void> {
  const info = getWallpaperEngine(false)
  if (!info.enginePath) {
    await shell.openExternal('steam://rungameid/431960')
    return
  }
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(info.enginePath as string, [], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolvePromise()
    })
  })
}

export function showWallpaperProject(projectPath: string): void {
  const info = getWallpaperEngine(false)
  const item = info.wallpapers.find(
    (wallpaper) => resolve(wallpaper.projectPath) === resolve(projectPath)
  )
  if (!item) throw new Error('Wallpaper not found.')
  shell.showItemInFolder(item.projectPath)
}

interface DiscordCandidate {
  source: string
  root: string
  themes: string
}

function discordCandidates(): DiscordCandidate[] {
  const appData = app.getPath('appData')
  return [
    {
      source: 'Vencord',
      root: join(appData, 'Vencord'),
      themes: join(appData, 'Vencord', 'themes')
    },
    {
      source: 'BetterDiscord',
      root: join(appData, 'BetterDiscord'),
      themes: join(appData, 'BetterDiscord', 'themes')
    },
    {
      source: 'Vesktop',
      root: join(appData, 'vesktop'),
      themes: join(appData, 'vesktop', 'themes')
    },
    {
      source: 'Harbor',
      root: dataDir(),
      themes: join(dataDir(), 'themes')
    }
  ]
}

export function getDiscordThemeInfo(): DiscordThemeInfo {
  const folders: DiscordThemeFolder[] = []
  const themes: DiscordThemeItem[] = []

  for (const candidate of discordCandidates()) {
    const rootExists = existsSync(candidate.root)
    const exists = existsSync(candidate.themes)
    folders.push({
      source: candidate.source,
      path: candidate.themes,
      exists,
      rootExists
    })
    if (!exists) continue

    let entries: string[]
    try {
      entries = readdirSync(candidate.themes)
    } catch {
      continue
    }
    for (const filename of entries) {
      if (!/\.css$/i.test(filename)) continue
      const themePath = join(candidate.themes, filename)
      try {
        if (!statSync(themePath).isFile()) continue
      } catch {
        continue
      }
      themes.push({
        name: filename.replace(/\.theme\.css$/i, '').replace(/\.css$/i, ''),
        path: themePath,
        source: candidate.source
      })
    }
  }

  themes.sort(
    (a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name)
  )
  return { folders, themes }
}

export async function importDiscordTheme(win: BrowserWindow | null): Promise<DiscordThemeInfo | null> {
  const candidates = discordCandidates()
  const target =
    candidates.find((candidate) => existsSync(candidate.themes)) ??
    candidates.find((candidate) => existsSync(candidate.root))
  if (!target) {
    throw new Error('Vencord or BetterDiscord was not detected on this PC.')
  }

  const options: OpenDialogOptions = {
    title: 'Import a Discord theme',
    properties: ['openFile'],
    filters: [{ name: 'Discord theme CSS', extensions: ['css'] }]
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null

  mkdirSync(target.themes, { recursive: true })
  const destination = uniqueFilePath(target.themes, basename(result.filePaths[0]))
  copyFileSync(result.filePaths[0], destination)
  return getDiscordThemeInfo()
}

export async function openDiscordThemeFolder(source: string): Promise<void> {
  const candidate = discordCandidates().find((entry) => entry.source === source)
  if (!candidate) throw new Error('Unknown Discord theme folder.')
  if (!existsSync(candidate.root)) throw new Error(`${source} was not detected on this PC.`)
  mkdirSync(candidate.themes, { recursive: true })
  const error = await shell.openPath(candidate.themes)
  if (error) throw new Error(error)
}

export async function selectDiscordTheme(
  themePath: string | null,
  apply: boolean
): Promise<ThemeState> {
  let selectedPath = ''
  if (themePath) {
    const resolved = resolve(themePath)
    const allowed = discordCandidates().some((candidate) => {
      const root = `${resolve(candidate.themes)}${sep}`
      return (
        resolved.startsWith(root) &&
        resolved.toLowerCase().endsWith('.css') &&
        existsSync(resolved)
      )
    })
    if (!allowed) throw new Error('That theme is not in a supported Discord theme folder.')
    selectedPath = resolved
  }

  const assets = selectedPath ? await ensureAssets(selectedPath) : null
  if (!selectedPath) assetCache = null

  const previous = getSettings().theme
  const palette = assets?.palette ?? null
  const artworkPath = assets?.artworkPath ?? ''
  const reselecting = previous.discordThemePath === selectedPath
  const theme: ThemeSettings = {
    ...previous,
    discordThemePath: selectedPath,
    applyDiscordTheme: Boolean(selectedPath) && apply,
    discordInjectIntoPages: selectedPath ? previous.discordInjectIntoPages : false,
    discordPalette: palette,
    discordArtworkPath: artworkPath,
    // Themes with artwork should show it by default; re-selecting the same
    // theme keeps whatever the user chose.
    discordUseArtwork: artworkPath
      ? reselecting
        ? previous.discordUseArtwork
        : true
      : false,
    // Adopt the theme's own accent so the launcher matches it out of the box;
    // the accent picker can still override it afterwards.
    accent: palette?.accent ?? previous.accent
  }
  const state = writeTheme(theme)
  refreshDiscordTheme()
  return state
}

/* ------------------------------------------------------------------ */
/* Online themes                                                       */
/* ------------------------------------------------------------------ */

const ONLINE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function downloadDir(kind: 'themes' | 'wallpapers'): string {
  const dir = join(dataDir(), kind)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function safeFileName(raw: string, fallback: string): string {
  const name = basename(decodeURIComponent(raw))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .trim()
  return name || fallback
}

async function downloadFile(
  url: string,
  directory: string,
  fileName: string,
  maxBytes: number
): Promise<string> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error("That link doesn't look valid.")
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https links are supported.')
  }
  const response = await net.fetch(parsed.toString(), {
    headers: { 'User-Agent': ONLINE_USER_AGENT },
    signal: AbortSignal.timeout(30000)
  })
  if (!response.ok) throw new Error(`Download failed (${response.status}).`)
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length === 0) throw new Error('The download was empty.')
  if (buffer.length > maxBytes) throw new Error('That file is too large.')
  const target = uniqueFilePath(directory, fileName)
  writeFileSync(target, buffer)
  return target
}

function wallpaperKind(filePath: string): 'image' | 'video' | null {
  const extension = extname(filePath).toLowerCase()
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (VIDEO_EXTENSIONS.has(extension)) return 'video'
  return null
}

function applyWallpaperFile(filePath: string): ThemeState {
  const kind = wallpaperKind(filePath)
  if (!kind) throw new Error('Use an image, GIF, or video file.')
  const theme: ThemeSettings = {
    ...getSettings().theme,
    backgroundPath: filePath,
    backgroundKind: kind,
    backgroundName: basename(filePath),
    backgroundSource: 'Downloaded'
  }
  return writeTheme(theme)
}

function copyInto(directory: string, sourcePath: string): string {
  const target = uniqueFilePath(directory, safeFileName(basename(sourcePath), 'theme'))
  copyFileSync(sourcePath, target)
  return target
}

async function installThemeCss(url: string): Promise<ThemeState> {
  const name = safeFileName(new URL(url).pathname, 'online-theme.theme.css')
  const fileName = /\.css$/i.test(name) ? name : `${name}.theme.css`
  const target = await downloadFile(url, downloadDir('themes'), fileName, 3_000_000)
  return selectDiscordTheme(target, true)
}

async function installWallpaperUrl(url: string): Promise<ThemeState> {
  const name = safeFileName(new URL(url).pathname, 'wallpaper')
  const extension = extname(name).toLowerCase()
  if (!IMAGE_EXTENSIONS.has(extension) && !VIDEO_EXTENSIONS.has(extension)) {
    throw new Error('Use an image, GIF, or video link.')
  }
  const target = await downloadFile(url, downloadDir('wallpapers'), name, 40_000_000)
  return applyWallpaperFile(target)
}

/** Installs a theme from a direct link, deciding by file extension. */
export async function installOnlineTheme(url: string): Promise<ThemeInstallResult> {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    throw new Error("That link doesn't look valid.")
  }
  const extension = extname(pathname).toLowerCase()
  if (extension === '.css') {
    return { kind: 'discord', theme: await installThemeCss(url) }
  }
  if (IMAGE_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension)) {
    return { kind: 'wallpaper', theme: await installWallpaperUrl(url) }
  }
  throw new Error('Use a .theme.css, image, GIF, or video link.')
}

/** Picks a theme or wallpaper file and installs it from the local disk. */
export async function installOnlineThemeFromFile(
  win: BrowserWindow | null
): Promise<ThemeInstallResult | null> {
  const options: OpenDialogOptions = {
    title: 'Install a theme or wallpaper',
    properties: ['openFile'],
    filters: [
      {
        name: 'Themes and wallpapers',
        extensions: [
          'css',
          'png',
          'jpg',
          'jpeg',
          'webp',
          'gif',
          'bmp',
          'mp4',
          'm4v',
          'webm',
          'ogv',
          'ogg',
          'mov'
        ]
      }
    ]
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null

  const sourcePath = result.filePaths[0]
  if (extname(sourcePath).toLowerCase() === '.css') {
    const target = copyInto(downloadDir('themes'), sourcePath)
    return { kind: 'discord', theme: await selectDiscordTheme(target, true) }
  }
  if (!wallpaperKind(sourcePath)) throw new Error('Use a theme CSS, image, GIF, or video file.')
  const target = copyInto(downloadDir('wallpapers'), sourcePath)
  return { kind: 'wallpaper', theme: applyWallpaperFile(target) }
}

export function listThemeWallpapers(): ThemeWallpaper[] {
  const directory = downloadDir('wallpapers')
  const active = getSettings().theme.backgroundPath
  const entries: ThemeWallpaper[] = []
  for (const file of readdirSync(directory)) {
    const full = join(directory, file)
    const kind = wallpaperKind(full)
    if (!kind) continue
    entries.push({
      name: file,
      path: full,
      url: registerMediaFile(full),
      kind,
      active: active === full
    })
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name))
}

function assertWallpaperPath(filePath: string): string {
  const directory = resolve(downloadDir('wallpapers'))
  const target = resolve(filePath)
  if (target !== directory && !target.startsWith(`${directory}${sep}`)) {
    throw new Error('That wallpaper is not in the Harbor wallpaper folder.')
  }
  if (!existsSync(target)) throw new Error('That wallpaper no longer exists.')
  return target
}

export function applyDownloadedWallpaper(filePath: string): ThemeState {
  return applyWallpaperFile(assertWallpaperPath(filePath))
}

export function removeDownloadedWallpaper(filePath: string): ThemeWallpaper[] {
  const target = assertWallpaperPath(filePath)
  try {
    unlinkSync(target)
  } catch {
    throw new Error('Could not delete that wallpaper.')
  }
  if (getSettings().theme.backgroundPath === target) {
    writeTheme({
      ...getSettings().theme,
      backgroundPath: '',
      backgroundKind: 'none',
      backgroundName: '',
      backgroundSource: ''
    })
  }
  return listThemeWallpapers()
}
