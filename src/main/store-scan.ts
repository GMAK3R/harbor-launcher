import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import { existsSync, readFileSync, readdirSync } from 'fs'
import { join, normalize } from 'path'
import { net } from 'electron'
import type { GameSource, StoreScanSummary } from '../shared/types'
import {
  getSettings,
  readGames,
  saveCoverFromBuffer,
  saveSettings,
  toGame,
  writeGames,
  type StoredGame
} from './store'

/**
 * Imports games the user already has installed through Steam or Epic, so the
 * library can show their box art and launch them through the store client
 * instead of requiring a hand-picked executable.
 *
 * Steam is read from its library folders and `appmanifest_*.acf` files; Epic is
 * read from the launcher's `LauncherInstalled.dat` plus each game's `.egstore`
 * manifest. Nothing is written outside Harbor's own data folder.
 */

// Tools, runtimes and redistributables that show up as Steam "apps" but aren't games.
const STEAM_APP_BLOCKLIST = new Set([
  '228980', // Steamworks Common Redistributables
  '1070560', // Steam Linux Runtime 1.0
  '1391110', // Steam Linux Runtime 2.0
  '1493710', // Proton Experimental
  '1887720', // Proton 7.0
  '2348590', // Proton 8.0
  '250820', // SteamVR
  '431960' // Wallpaper Engine
])
const STEAM_NAME_BLOCKLIST =
  /^(steamworks|steam linux runtime|proton|steamvr|steam ?vr)/i

function fetchBuffer(url: string, timeout = 15000): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    net
      .fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return resolve(null)
        const buffer = Buffer.from(await response.arrayBuffer())
        resolve(buffer.length > 512 && buffer.length < 8_000_000 ? buffer : null)
      })
      .catch(() => resolve(null))
      .finally(() => clearTimeout(timer))
  })
}

function run(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : String(stdout))
    })
  })
}

/* ------------------------------------------------------------------ */
/* Steam                                                               */
/* ------------------------------------------------------------------ */

async function findSteamPath(): Promise<string | null> {
  const fromRegistry = await run('reg', [
    'query',
    'HKCU\\Software\\Valve\\Steam',
    '/v',
    'SteamPath'
  ])
  const match = fromRegistry ? /SteamPath\s+REG_SZ\s+(.+)/i.exec(fromRegistry) : null
  const candidates = [
    match?.[1]?.trim().replace(/\//g, '\\'),
    process.env['ProgramFiles(x86)']
      ? join(process.env['ProgramFiles(x86)'] as string, 'Steam')
      : null,
    'C:\\Program Files (x86)\\Steam'
  ].filter((value): value is string => Boolean(value))

  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'steamapps'))) return candidate
  }
  return null
}

function readLibraryFolders(steamPath: string): string[] {
  const folders = new Set<string>([normalize(steamPath)])
  const file = join(steamPath, 'steamapps', 'libraryfolders.vdf')
  if (!existsSync(file)) return [...folders]
  try {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/"path"\s+"([^"]+)"/gi)) {
      const path = normalize(match[1].replace(/\\\\/g, '\\'))
      if (path) folders.add(path)
    }
  } catch {
    // Unreadable library file: the main install still works.
  }
  return [...folders]
}

interface SteamApp {
  appId: string
  name: string
  installDir: string
  library: string
}

function readSteamLibrary(library: string): SteamApp[] {
  const steamApps = join(library, 'steamapps')
  if (!existsSync(steamApps)) return []
  let files: string[]
  try {
    files = readdirSync(steamApps).filter((file) => /^appmanifest_\d+\.acf$/i.test(file))
  } catch {
    return []
  }

  const apps: SteamApp[] = []
  for (const file of files) {
    try {
      const text = readFileSync(join(steamApps, file), 'utf8')
      const fields = new Map<string, string>()
      for (const match of text.matchAll(/"([A-Za-z0-9_]+)"\s+"([^"]*)"/g)) {
        fields.set(match[1].toLowerCase(), match[2])
      }
      const appId = fields.get('appid') ?? /appmanifest_(\d+)/i.exec(file)?.[1]
      const name = fields.get('name')
      const installDir = fields.get('installdir')
      const stateFlags = Number(fields.get('stateflags') ?? 0)
      if (!appId || !name || !installDir) continue
      // Bit 4 means fully installed; updates in progress keep that bit set too.
      if ((stateFlags & 4) !== 4) continue
      if (STEAM_APP_BLOCKLIST.has(appId) || STEAM_NAME_BLOCKLIST.test(name)) continue
      apps.push({ appId, name, installDir, library })
    } catch {
      // Skip a corrupt manifest rather than failing the whole scan.
    }
  }
  return apps
}

function steamInstallPath(app: SteamApp): string {
  return join(app.library, 'steamapps', 'common', app.installDir)
}

async function downloadSteamCover(appId: string): Promise<string | undefined> {
  const urls = [
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`,
    `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
  ]
  for (const url of urls) {
    const buffer = await fetchBuffer(url)
    if (!buffer) continue
    const saved = saveCoverFromBuffer(buffer)
    if (saved) return saved
  }
  return undefined
}

/* ------------------------------------------------------------------ */
/* Epic                                                                */
/* ------------------------------------------------------------------ */

interface EpicApp {
  appName: string
  name: string
  installPath: string
  coverPath?: string
  coverUrl?: string
  isGame: boolean
}

function epicProgramData(): string {
  return process.env.ProgramData ?? 'C:\\ProgramData'
}

function readEpicManifest(installPath: string): string {
  const storeDir = join(installPath, '.egstore')
  if (!existsSync(storeDir)) return ''
  try {
    const file = readdirSync(storeDir).find((entry) => entry.toLowerCase().endsWith('.item'))
    if (!file) return ''
    // The manifest mixes binary data with JSON, so read it as text and pick fields.
    return readFileSync(join(storeDir, file), 'latin1')
  } catch {
    return ''
  }
}

function prettifyEpicName(appName: string): string {
  return appName
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
}

function readEpicApps(): EpicApp[] {
  const file = join(epicProgramData(), 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat')
  if (!existsSync(file)) return []

  let list: Array<{ AppName?: string; InstallLocation?: string }>
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      InstallationList?: Array<{ AppName?: string; InstallLocation?: string }>
    }
    list = parsed.InstallationList ?? []
  } catch {
    return []
  }

  const apps: EpicApp[] = []
  for (const entry of list) {
    const appName = entry.AppName?.trim()
    const installPath = entry.InstallLocation?.trim()
    if (!appName || !installPath) continue
    if (/^(UnrealEngine|EpicGamesLauncher)/i.test(appName)) continue

    const manifest = readEpicManifest(installPath)
    const displayName = /"DisplayName"\s*:\s*"([^"]+)"/i.exec(manifest)?.[1]?.trim()
    const categories = /"AppCategories"\s*:\s*\[([^\]]*)\]/i.exec(manifest)?.[1]
    const thumbnail = /"Thumbnail"\s*:\s*"([^"]+)"/i.exec(manifest)?.[1]?.trim()
    const isGame = !categories || /"games"/i.test(categories)

    apps.push({
      appName,
      name: displayName || prettifyEpicName(appName),
      installPath,
      coverPath: thumbnail && !/^https?:/i.test(thumbnail) ? thumbnail : undefined,
      coverUrl: thumbnail && /^https?:/i.test(thumbnail) ? thumbnail : undefined,
      isGame
    })
  }
  return apps
}

async function epicCover(app: EpicApp): Promise<string | undefined> {
  if (app.coverUrl) {
    const buffer = await fetchBuffer(app.coverUrl)
    if (buffer) {
      const saved = saveCoverFromBuffer(buffer)
      if (saved) return saved
    }
  }
  if (app.coverPath && existsSync(app.coverPath)) {
    try {
      const saved = saveCoverFromBuffer(readFileSync(app.coverPath))
      if (saved) return saved
    } catch {
      // Unreadable local artwork: fall back to the initial tile.
    }
  }
  return undefined
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

function entryKey(source: GameSource, storeId: string): string {
  return `${source}:${storeId}`
}

function findExisting(
  games: StoredGame[],
  source: GameSource,
  storeId: string,
  name: string
): StoredGame | undefined {
  const byKey = games.find((game) => game.source === source && game.storeId === storeId)
  if (byKey) return byKey
  const normalized = name.trim().toLowerCase()
  return games.find(
    (game) =>
      game.name.trim().toLowerCase() === normalized &&
      (!game.source || game.source === 'manual')
  )
}

interface ScannedGame {
  source: GameSource
  storeId: string
  name: string
  installPath?: string
  storeUrl?: string
  storeLabel: string
  cover?: string
}

async function scanSteam(): Promise<{ apps: ScannedGame[]; error?: string }> {
  const steamPath = await findSteamPath()
  if (!steamPath) return { apps: [], error: 'Steam was not detected on this PC.' }

  const apps: ScannedGame[] = []
  const seen = new Set<string>()
  for (const library of readLibraryFolders(steamPath)) {
    for (const entry of readSteamLibrary(library)) {
      if (seen.has(entry.appId)) continue
      seen.add(entry.appId)
      apps.push({
        source: 'steam',
        storeId: entry.appId,
        name: entry.name,
        installPath: steamInstallPath(entry),
        storeUrl: `https://store.steampowered.com/app/${entry.appId}/`,
        storeLabel: 'Steam'
      })
    }
  }
  return { apps }
}

function scanEpic(): ScannedGame[] {
  return readEpicApps()
    .filter((app) => app.isGame)
    .map((app) => ({
      source: 'epic' as const,
      storeId: app.appName,
      name: app.name,
      installPath: app.installPath,
      storeLabel: 'Epic Games'
    }))
}

async function fetchCoverFor(game: ScannedGame): Promise<string | undefined> {
  if (game.source === 'steam') return downloadSteamCover(game.storeId)
  const epicApp = readEpicApps().find((app) => app.appName === game.storeId)
  return epicApp ? epicCover(epicApp) : undefined
}

export async function scanGameStores(): Promise<StoreScanSummary> {
  const settings = getSettings()
  const ignored = new Set(settings.ignoredStoreGames ?? [])
  const games = readGames()
  const errors: string[] = []

  const steam = await scanSteam()
  if (steam.error) errors.push(steam.error)
  const epic = scanEpic()

  const pending = [...steam.apps, ...epic].filter(
    (game) => !ignored.has(entryKey(game.source, game.storeId))
  )

  let added = 0
  let updated = 0

  for (const scanned of pending) {
    const existing = findExisting(games, scanned.source, scanned.storeId, scanned.name)

    if (existing) {
      let dirty = false
      if (existing.source !== scanned.source) {
        existing.source = scanned.source
        dirty = true
      }
      if (existing.storeId !== scanned.storeId) {
        existing.storeId = scanned.storeId
        dirty = true
      }
      if (scanned.installPath && existing.installPath !== scanned.installPath) {
        existing.installPath = scanned.installPath
        dirty = true
      }
      if (!existing.store) {
        existing.store = scanned.storeLabel
        dirty = true
      }
      if (!existing.storeUrl && scanned.storeUrl) {
        existing.storeUrl = scanned.storeUrl
        dirty = true
      }
      if (!existing.coverFile) {
        const cover = await fetchCoverFor(scanned)
        if (cover) {
          existing.coverFile = cover
          dirty = true
        }
      }
      if (dirty) updated += 1
      continue
    }

    const cover = await fetchCoverFor(scanned)
    games.push({
      id: randomUUID(),
      name: scanned.name,
      source: scanned.source,
      storeId: scanned.storeId,
      installPath: scanned.installPath,
      store: scanned.storeLabel,
      storeUrl: scanned.storeUrl,
      coverFile: cover,
      addedAt: Date.now()
    })
    added += 1
  }

  if (added > 0 || updated > 0) writeGames(games)

  const result: StoreScanSummary = {
    steam: steam.apps.length,
    epic: epic.length,
    added,
    updated,
    hidden: ignored.size,
    errors,
    games: games.map(toGame)
  }
  return result
}

export function restoreHiddenStoreGames(): Promise<StoreScanSummary> {
  const settings = getSettings()
  if (settings.ignoredStoreGames.length > 0) {
    saveSettings({ ...settings, ignoredStoreGames: [] })
  }
  return scanGameStores()
}

/** Called shortly after launch: imports anything new without blocking startup. */
export async function autoScanGameStores(): Promise<StoreScanSummary | null> {
  if (!getSettings().scanStoresOnLaunch) return null
  try {
    const summary = await scanGameStores()
    return summary.added > 0 ? summary : null
  } catch {
    return null
  }
}
