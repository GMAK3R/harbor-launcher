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
 * Steam is read from its library folders and `appmanifest_*.acf` files.
 * Epic is read from the current launcher's `installations.jsonl` (v2, stored in
 * `%LOCALAPPDATA%\com.epicgames.eglv2`) and the older `LauncherInstalled.dat`,
 * with names from the launcher's library cache and art from the store catalog.
 * Nothing is written outside Harbor's own data folder.
 */

const EPIC_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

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
      .fetch(url, { signal: controller.signal, headers: { 'User-Agent': EPIC_USER_AGENT } })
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

function readJsonFile<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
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
  /** Epic AppName / artifact id, e.g. "Sugar" for Rocket League. */
  appName: string
  name: string
  installPath: string
  storeUrl?: string
  coverPath?: string
  coverUrl?: string
  isGame: boolean
}

interface EpicLibrary {
  /** AppName -> store title, from the launcher's library cache. */
  titles: Map<string, string>
  /** Namespace id -> store slug, used to build store links. */
  slugs: Map<string, string>
}

function epicProgramData(): string {
  return process.env.ProgramData ?? 'C:\\ProgramData'
}

/** Every folder that might hold Epic launcher state. */
async function epicStateDirs(): Promise<string[]> {
  const fromRegistry = await run('reg', [
    'query',
    'HKCU\\Software\\Epic Games\\EpicGamesLauncher',
    '/v',
    'AppDataPath'
  ])
  const match = fromRegistry ? /AppDataPath\s+REG_SZ\s+(.+)/i.exec(fromRegistry) : null
  const local = process.env.LOCALAPPDATA
  const candidates = [
    match?.[1]?.trim(),
    local ? join(local, 'com.epicgames.eglv2') : null,
    local ? join(local, 'EpicGamesLauncher') : null
  ].filter((value): value is string => Boolean(value))

  const dirs: string[] = []
  for (const candidate of candidates) {
    if (!existsSync(candidate) || dirs.includes(candidate)) continue
    dirs.push(candidate)
  }
  return dirs
}

/** Reads cached titles and store slugs from an Epic launcher data folder. */
function readEpicLibrary(dataDir: string): EpicLibrary {
  const library: EpicLibrary = { titles: new Map(), slugs: new Map() }

  const accounts = join(dataDir, 'cache', 'prod', 'account')
  if (existsSync(accounts)) {
    try {
      for (const entry of readdirSync(accounts, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const cache = readJsonFile<{ items?: Array<{ appId?: { appName?: string }; title?: string }> }>(
          join(accounts, entry.name, 'library-cache.json')
        )
        for (const item of cache?.items ?? []) {
          const appName = item.appId?.appName
          if (appName && item.title) library.titles.set(appName, item.title)
        }
      }
    } catch {
      // Library cache is optional; names fall back to the app name.
    }
  }

  const mapping = readJsonFile<{ mapping?: Record<string, string> }>(
    join(dataDir, 'cache', 'prod', 'product-mapping-cache.json')
  )
  for (const [namespace, slug] of Object.entries(mapping?.mapping ?? {})) {
    if (typeof slug === 'string') library.slugs.set(namespace, slug)
  }
  return library
}

interface EpicInstallationEntry {
  installationId?: string
  complete?: boolean
  dir?: string
  artifactId?: string
  namespace?: string
}

/**
 * Reads the current launcher's `installations.jsonl`. The file is append-only and
 * may hold several records per installation, so the last record per installation
 * id wins (and only completed installs are imported).
 */
function readEpicV2Apps(dataDir: string, library: EpicLibrary): EpicApp[] {
  const file = join(dataDir, 'installations.jsonl')
  if (!existsSync(file)) return []

  let lines: string[]
  try {
    lines = readFileSync(file, 'utf8').split(/\r?\n/)
  } catch {
    return []
  }

  const latest = new Map<string, EpicInstallationEntry>()
  for (const line of lines) {
    const text = line.trim()
    if (!text.startsWith('{')) continue
    const entry = (() => {
      try {
        return JSON.parse(text) as EpicInstallationEntry
      } catch {
        return null
      }
    })()
    if (!entry?.installationId) continue
    latest.set(entry.installationId, entry)
  }

  const apps: EpicApp[] = []
  for (const entry of latest.values()) {
    if (entry.complete === false) continue
    const appName = entry.artifactId?.trim()
    const installPath = entry.dir?.trim()
    if (!appName || !installPath || !existsSync(installPath)) continue
    if (/^(UnrealEngine|EpicGamesLauncher)/i.test(appName)) continue

    const title = library.titles.get(appName)
    const slug = entry.namespace ? library.slugs.get(entry.namespace) : undefined
    apps.push({
      appName,
      name: title ? cleanEpicTitle(title) : prettifyEpicName(appName),
      installPath,
      storeUrl: slug ? `https://store.epicgames.com/en-US/p/${slug}` : undefined,
      isGame: true
    })
  }
  return apps
}

/** Older launcher: LauncherInstalled.dat plus a per-game `.egstore` manifest. */
function readEpicLegacyApps(): EpicApp[] {
  const file = join(epicProgramData(), 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat')
  if (!existsSync(file)) return []

  const parsed = readJsonFile<{
    InstallationList?: Array<{ AppName?: string; InstallLocation?: string }>
  }>(file)
  const list = parsed?.InstallationList ?? []

  const apps: EpicApp[] = []
  for (const entry of list) {
    const appName = entry.AppName?.trim()
    const installPath = entry.InstallLocation?.trim()
    if (!appName || !installPath) continue
    if (/^(UnrealEngine|EpicGamesLauncher)/i.test(appName)) continue

    const manifest = readLegacyEpicManifest(installPath)
    const displayName = /"DisplayName"\s*:\s*"([^"]+)"/i.exec(manifest)?.[1]?.trim()
    const categories = /"AppCategories"\s*:\s*\[([^\]]*)\]/i.exec(manifest)?.[1]
    const thumbnail = /"Thumbnail"\s*:\s*"([^"]+)"/i.exec(manifest)?.[1]?.trim()

    apps.push({
      appName,
      name: displayName ? cleanEpicTitle(displayName) : prettifyEpicName(appName),
      installPath,
      coverPath: thumbnail && !/^https?:/i.test(thumbnail) ? thumbnail : undefined,
      coverUrl: thumbnail && /^https?:/i.test(thumbnail) ? thumbnail : undefined,
      isGame: !categories || /"games"/i.test(categories)
    })
  }
  return apps
}

function readLegacyEpicManifest(installPath: string): string {
  const storeDir = join(installPath, '.egstore')
  if (!existsSync(storeDir)) return ''
  try {
    // Manifests are named `.item` in older builds and `.manifest` in newer ones.
    const file = readdirSync(storeDir).find((entry) => /\.(item|manifest)$/i.test(entry))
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

function cleanEpicTitle(value: string): string {
  return value.replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim()
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

interface EpicStoreArt {
  buffer?: Buffer
  slug?: string
}

/**
 * Looks a title up in Epic's public store catalog. The store answers without
 * authentication, and its `OfferImageTall` image is a 1200x1600 box-art cover.
 */
async function fetchEpicStoreArt(title: string): Promise<EpicStoreArt | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch('https://store.epicgames.com/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': EPIC_USER_AGENT
      },
      body: JSON.stringify({
        query: `query HarborStoreSearch($keywords: String!, $country: String!, $locale: String!) {
          Catalog {
            searchStore(keywords: $keywords, country: $country, locale: $locale) {
              elements { title productSlug keyImages { type url } }
            }
          }
        }`,
        variables: { keywords: title, country: 'US', locale: 'en-US' }
      }),
      signal: controller.signal
    })
    if (!response.ok) return null

    const payload = (await response.json()) as {
      data?: {
        Catalog?: {
          searchStore?: {
            elements?: Array<{
              title?: string
              productSlug?: string
              keyImages?: Array<{ type?: string; url?: string }>
            }>
          }
        }
      }
    }
    const elements = payload.data?.Catalog?.searchStore?.elements ?? []
    if (elements.length === 0) return null

    const wanted = normalizeTitle(title)
    const match =
      elements.find((element) => normalizeTitle(element.title ?? '') === wanted) ?? elements[0]
    const images = match.keyImages ?? []
    const image =
      images.find((entry) => entry.type === 'OfferImageTall') ??
      images.find((entry) => entry.type === 'OfferImageWide') ??
      images.find((entry) => entry.type === 'Thumbnail')
    const buffer = image?.url ? await fetchBuffer(image.url) : null
    return { buffer: buffer ?? undefined, slug: match.productSlug ?? undefined }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function scanEpic(): Promise<ScannedGame[]> {
  const apps: EpicApp[] = []

  for (const dir of await epicStateDirs()) {
    const library = readEpicLibrary(dir)
    apps.push(...readEpicV2Apps(dir, library))
  }
  apps.push(...readEpicLegacyApps())

  // The same game can appear in both stores of data; prefer the richest entry.
  const byName = new Map<string, EpicApp>()
  for (const app of apps) {
    if (!app.isGame) continue
    const existing = byName.get(app.appName)
    if (!existing) {
      byName.set(app.appName, app)
      continue
    }
    byName.set(app.appName, {
      ...existing,
      ...app,
      name:
        existing.name !== prettifyEpicName(existing.appName) ? existing.name : app.name,
      storeUrl: existing.storeUrl ?? app.storeUrl,
      coverPath: existing.coverPath ?? app.coverPath,
      coverUrl: existing.coverUrl ?? app.coverUrl
    })
  }

  return [...byName.values()].map((app) => ({
    source: 'epic' as const,
    storeId: app.appName,
    name: app.name,
    installPath: app.installPath,
    storeUrl: app.storeUrl,
    storeLabel: 'Epic Games',
    coverPath: app.coverPath,
    coverUrl: app.coverUrl
  }))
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
  coverPath?: string
  coverUrl?: string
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

interface ArtBudget {
  /** Stop calling the Epic store after this timestamp so a scan can't hang. */
  deadline: number
}

async function coverFor(
  game: ScannedGame,
  budget: ArtBudget
): Promise<{ coverFile?: string; storeUrl?: string }> {
  if (game.source === 'steam') {
    return { coverFile: await downloadSteamCover(game.storeId) }
  }

  if (game.coverUrl) {
    const buffer = await fetchBuffer(game.coverUrl)
    if (buffer) {
      const coverFile = saveCoverFromBuffer(buffer)
      if (coverFile) return { coverFile, storeUrl: game.storeUrl }
    }
  }
  if (game.coverPath && existsSync(game.coverPath)) {
    try {
      const coverFile = saveCoverFromBuffer(readFileSync(game.coverPath))
      if (coverFile) return { coverFile, storeUrl: game.storeUrl }
    } catch {
      // Unreadable local artwork: try the store catalog below.
    }
  }

  if (Date.now() > budget.deadline) return { storeUrl: game.storeUrl }
  const art = await fetchEpicStoreArt(game.name)
  const coverFile = art?.buffer ? saveCoverFromBuffer(art.buffer) : undefined
  return {
    coverFile,
    storeUrl: art?.slug ? `https://store.epicgames.com/en-US/p/${art.slug}` : game.storeUrl
  }
}

export async function scanGameStores(): Promise<StoreScanSummary> {
  const settings = getSettings()
  const ignored = new Set(settings.ignoredStoreGames ?? [])
  const games = readGames()
  const errors: string[] = []
  const budget: ArtBudget = { deadline: Date.now() + 20000 }

  const steam = await scanSteam()
  if (steam.error) errors.push(steam.error)
  const epic = await scanEpic()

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
      if (!existing.coverFile || !existing.storeUrl) {
        const art = await coverFor(scanned, budget)
        if (!existing.coverFile && art.coverFile) {
          existing.coverFile = art.coverFile
          dirty = true
        }
        if (!existing.storeUrl && art.storeUrl) {
          existing.storeUrl = art.storeUrl
          dirty = true
        }
      }
      if (dirty) updated += 1
      continue
    }

    const art = await coverFor(scanned, budget)
    games.push({
      id: randomUUID(),
      name: scanned.name,
      source: scanned.source,
      storeId: scanned.storeId,
      installPath: scanned.installPath,
      store: scanned.storeLabel,
      storeUrl: scanned.storeUrl ?? art.storeUrl,
      coverFile: art.coverFile,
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
