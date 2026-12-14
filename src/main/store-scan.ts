import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs'
import { basename, join, normalize } from 'path'
import { app, nativeImage, net } from 'electron'
import type { GameSource, StoreScanSummary } from '../shared/types'
import { fillMissingBoxArtQuiet } from './launchbox'
import { enrichSteamKinds, resolveKind } from './game-types'
import { fetchXboxProduct, scanXbox, scanXboxOwned } from './xbox'
import { scanOtherLaunchers } from './launchers'
import {
  COVER_VERSION,
  dataDir,
  getSettings,
  isCurrentCover,
  isWideArt,
  isWideCover,
  readGames,
  recomposeCover,
  removeIcon,
  saveCoverFromBuffer,
  saveIconFromBuffer,
  saveSettings,
  toGame,
  writeGames,
  type StoredGame
} from './store'
import { registerAmbientGames, setClientPlaytime } from './playtime'
import { importLauncherPlaytime } from './client-playtime'

/**
 * Imports the games a user owns through Steam or Epic, split into installed and
 * installable entries:
 *
 *  - Steam installed games come from `libraryfolders.vdf` + `appmanifest_*.acf`;
 *  - Steam owned games come from the Steam Web API (the client keeps no local
 *    list, and private profiles can't be read from the community site);
 *  - Epic installed games come from the current launcher's `installations.jsonl`
 *    (v2) or the older `LauncherInstalled.dat`;
 *  - Epic owned games come from the launcher's local library cache, with art
 *    from the public store catalog.
 *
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
  '250820' // SteamVR
])
const STEAM_NAME_BLOCKLIST =
  /^(steamworks|steam linux runtime|proton|steamvr|steam ?vr)/i

const EXTRA_CONTENT_PATTERN =
  /(soundtrack|art ?book|wallpaper|mod ?kit|digital content|bonus content|upgrade kit|expansion pass|season pass|content$)/i

const STEAM_OWNED_CACHE_MS = 6 * 60 * 60 * 1000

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

function steamCoverUrl(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}

/** Official Steam art in order of preference: portrait capsule, then header. */
export function steamCapsuleUrls(appId: string): string[] {
  return [
    steamCoverUrl(appId),
    `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
  ]
}

async function downloadSteamCover(
  appId: string
): Promise<{ coverFile: string; wide: boolean } | undefined> {
  for (const url of steamCapsuleUrls(appId)) {
    const buffer = await fetchBuffer(url)
    if (!buffer) continue
    const wide = isWideArt(buffer)
    const saved = saveCoverFromBuffer(buffer)
    if (saved) return { coverFile: saved, wide }
  }
  return undefined
}

/** SteamID64 of the account the client last used on this PC. */
function steamLoginUserId(steamPath: string): string | null {
  const file = join(steamPath, 'config', 'loginusers.vdf')
  if (!existsSync(file)) return null
  try {
    const text = readFileSync(file, 'utf8')
    let fallback: string | null = null
    for (const match of text.matchAll(/"(\d{17})"\s*\{([\s\S]*?)\n\t\}/g)) {
      const id = match[1]
      if (!fallback) fallback = id
      if (/"MostRecent"\s+"1"/i.test(match[2])) return id
    }
    return fallback
  } catch {
    return null
  }
}

interface SteamOwnedGame {
  appid: number
  name: string
  /** Minutes Steam reports for this account, when the API returned them. */
  playtimeForever?: number
  /** Epoch seconds of the last session, when the API returned it. */
  lastPlayed?: number
}

interface SteamOwnedCache {
  fetchedAt: number
  steamId: string
  games: SteamOwnedGame[]
}

interface SteamOwnedResult {
  games: SteamOwnedGame[]
  error?: string
}

async function fetchSteamOwned(steamPath: string, apiKey: string): Promise<SteamOwnedResult> {
  const steamId = steamLoginUserId(steamPath)
  if (!steamId) return { games: [], error: 'Steam account was not found on this PC.' }

  const cacheFile = join(dataDir(), 'steam-owned.json')
  const cached = readJsonFile<SteamOwnedCache>(cacheFile)
  if (
    cached &&
    cached.steamId === steamId &&
    Array.isArray(cached.games) &&
    Date.now() - cached.fetchedAt < STEAM_OWNED_CACHE_MS
  ) {
    return { games: cached.games }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const url =
      'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/' +
      `?key=${encodeURIComponent(apiKey.trim())}&steamid=${steamId}` +
      '&include_appinfo=1&include_played_free_games=1&format=json'
    const response = await net.fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': EPIC_USER_AGENT }
    })
    if (!response.ok) {
      return {
        games: [],
        error:
          response.status === 403
            ? 'Steam rejected the API key. Check it in Settings → Game library.'
            : `Steam API error ${response.status}.`
      }
    }
    const payload = (await response.json()) as {
      response?: {
        games?: Array<{
          appid?: number
          name?: string
          playtime_forever?: number
          rtime_last_played?: number
        }>
      }
    }
    const games = (payload.response?.games ?? [])
      .filter((game) => game.appid && game.name)
      .map((game) => ({
        appid: game.appid as number,
        name: game.name as string,
        playtimeForever:
          typeof game.playtime_forever === 'number' ? game.playtime_forever : undefined,
        lastPlayed:
          typeof game.rtime_last_played === 'number' && game.rtime_last_played > 0
            ? game.rtime_last_played
            : undefined
      }))
    writeFileSync(cacheFile, JSON.stringify({ fetchedAt: Date.now(), steamId, games }))
    return { games }
  } catch {
    return { games: [], error: 'Steam could not be reached.' }
  } finally {
    clearTimeout(timer)
  }
}

/* ------------------------------------------------------------------ */
/* Epic                                                                */
/* ------------------------------------------------------------------ */

interface EpicApp {
  /** Epic AppName / artifact id, e.g. "Sugar" for Rocket League. */
  appName: string
  name: string
  installPath: string
  namespaceId?: string
  itemId?: string
  storeUrl?: string
  coverPath?: string
  coverUrl?: string
  isGame: boolean
}

interface EpicLibraryItem {
  appName: string
  namespaceId: string
  itemId: string
  title: string
}

interface EpicLibrary {
  /** AppName -> store title, from the launcher's library cache. */
  titles: Map<string, string>
  /** Namespace id -> store slug, used to build store links. */
  slugs: Map<string, string>
  /** Every owned item the launcher knows about, installed or not. */
  items: Map<string, EpicLibraryItem>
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

/** Reads cached titles, owned items and store slugs from an Epic data folder. */
function readEpicLibrary(dataDirPath: string): EpicLibrary {
  const library: EpicLibrary = { titles: new Map(), slugs: new Map(), items: new Map() }

  const accounts = join(dataDirPath, 'cache', 'prod', 'account')
  if (existsSync(accounts)) {
    try {
      for (const entry of readdirSync(accounts, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const cache = readJsonFile<{
          items?: Array<{
            appId?: { appName?: string; namespaceId?: string; itemId?: string }
            title?: string
          }>
        }>(join(accounts, entry.name, 'library-cache.json'))
        for (const item of cache?.items ?? []) {
          const appName = item.appId?.appName
          if (!appName) continue
          if (item.title) library.titles.set(appName, item.title)
          if (item.appId?.namespaceId && item.appId?.itemId) {
            library.items.set(appName, {
              appName,
              namespaceId: item.appId.namespaceId,
              itemId: item.appId.itemId,
              title: item.title ?? ''
            })
          }
        }
      }
    } catch {
      // Library cache is optional; names fall back to the app name.
    }
  }

  const mapping = readJsonFile<{ mapping?: Record<string, string> }>(
    join(dataDirPath, 'cache', 'prod', 'product-mapping-cache.json')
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
  itemId?: string
}

/**
 * Reads the current launcher's `installations.jsonl`. The file is append-only and
 * may hold several records per installation, so the last record per installation
 * id wins (and only completed installs are imported).
 */
function readEpicV2Apps(dataDirPath: string, library: EpicLibrary): EpicApp[] {
  const file = join(dataDirPath, 'installations.jsonl')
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
      namespaceId: entry.namespace,
      itemId: entry.itemId,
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
    InstallationList?: Array<{
      AppName?: string
      InstallLocation?: string
      NamespaceId?: string
      ItemId?: string
    }>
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
      namespaceId: entry.NamespaceId,
      itemId: entry.ItemId,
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

interface EpicStoreElement {
  title?: string
  productSlug?: string
  keyImages?: Array<{ type?: string; url?: string }>
}

/** Searches Epic's public store catalog (no authentication needed). */
async function searchEpicStore(title: string): Promise<EpicStoreElement | null> {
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
      data?: { Catalog?: { searchStore?: { elements?: EpicStoreElement[] } } }
    }
    const elements = payload.data?.Catalog?.searchStore?.elements ?? []
    if (elements.length === 0) return null

    const wanted = normalizeTitle(title)
    return elements.find((element) => normalizeTitle(element.title ?? '') === wanted) ?? elements[0]
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function epicImageUrl(element: EpicStoreElement | null): string | null {
  const images = element?.keyImages ?? []
  const image =
    images.find((entry) => entry.type === 'OfferImageTall') ??
    images.find((entry) => entry.type === 'OfferImageWide') ??
    images.find((entry) => entry.type === 'Thumbnail')
  return image?.url ?? null
}

/** Portrait box-art URL for a title, used by installable cards. */
export async function resolveEpicArtUrl(title: string): Promise<string | null> {
  return epicImageUrl(await searchEpicStore(title))
}

interface EpicStoreArt {
  buffer?: Buffer
  slug?: string
}

/** Downloads the portrait box art for a title (used when importing installed games). */
async function fetchEpicStoreArt(title: string): Promise<EpicStoreArt | null> {
  const element = await searchEpicStore(title)
  if (!element) return null
  const url = epicImageUrl(element)
  const buffer = url ? await fetchBuffer(url) : null
  return { buffer: buffer ?? undefined, slug: element.productSlug ?? undefined }
}

interface EpicScanResult {
  installed: ScannedGame[]
  owned: ScannedGame[]
}

async function scanEpic(): Promise<EpicScanResult> {
  const apps: EpicApp[] = []
  const ownedItems = new Map<string, EpicLibraryItem>()
  const storeUrls = new Map<string, string>()

  for (const dir of await epicStateDirs()) {
    const library = readEpicLibrary(dir)
    apps.push(...readEpicV2Apps(dir, library))
    for (const [appName, item] of library.items) {
      if (!ownedItems.has(appName)) ownedItems.set(appName, item)
    }
    for (const [namespace, slug] of library.slugs) {
      if (!storeUrls.has(namespace)) {
        storeUrls.set(namespace, `https://store.epicgames.com/en-US/p/${slug}`)
      }
    }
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
      namespaceId: existing.namespaceId ?? app.namespaceId,
      itemId: existing.itemId ?? app.itemId,
      storeUrl: existing.storeUrl ?? app.storeUrl,
      coverPath: existing.coverPath ?? app.coverPath,
      coverUrl: existing.coverUrl ?? app.coverUrl
    })
  }

  const installed = [...byName.values()].map((app) => ({
    source: 'epic' as const,
    storeId: app.appName,
    name: app.name,
    installPath: app.installPath,
    namespaceId: app.namespaceId,
    itemId: app.itemId,
    storeUrl: app.storeUrl ?? (app.namespaceId ? storeUrls.get(app.namespaceId) : undefined),
    storeLabel: 'Epic Games',
    installed: true,
    coverPath: app.coverPath,
    coverUrl: app.coverUrl
  }))

  const installedNames = new Set(installed.map((app) => app.storeId))
  const owned: ScannedGame[] = []
  for (const item of ownedItems.values()) {
    if (installedNames.has(item.appName)) continue
    const name = item.title ? cleanEpicTitle(item.title) : ''
    if (!name || EXTRA_CONTENT_PATTERN.test(name)) continue
    owned.push({
      source: 'epic',
      storeId: item.appName,
      name,
      namespaceId: item.namespaceId,
      itemId: item.itemId,
      storeLabel: 'Epic Games',
      storeUrl: storeUrls.get(item.namespaceId),
      installed: false
    })
  }

  return { installed, owned }
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

function entryKey(source: GameSource, storeId: string): string {
  return `${source}:${storeId}`
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase()
}

function findExisting(
  games: StoredGame[],
  source: GameSource,
  storeId: string,
  name: string
): StoredGame | undefined {
  const byKey = games.find((game) => game.source === source && game.storeId === storeId)
  if (byKey) return byKey
  const normalized = normalizedName(name)
  return games.find(
    (game) =>
      normalizedName(game.name) === normalized &&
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
  description?: string
  exePath?: string
  iconFile?: string
  iconPath?: string
  namespaceId?: string
  itemId?: string
  /** Xbox app launch id or launcher URI. */
  launchTarget?: string
  launchArgs?: string[]
  installed?: boolean
  imageUrl?: string
  coverPath?: string
  coverUrl?: string
  /**
   * A local install that Windows never finished registering. These bypass the
   * cross-store name dedupe so the broken copy stays visible in its store's
   * library and can be repaired.
   */
  repair?: boolean
}

interface SteamScanResult {
  apps: ScannedGame[]
  steamPath: string | null
  error?: string
}

async function scanSteam(): Promise<SteamScanResult> {
  const steamPath = await findSteamPath()
  if (!steamPath) {
    return { apps: [], steamPath: null, error: 'Steam was not detected on this PC.' }
  }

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
        storeLabel: 'Steam',
        installed: true
      })
    }
  }
  return { apps, steamPath }
}

interface SteamPlayed {
  /** Minutes Steam has recorded. */
  minutes: number
  /** Epoch ms of the last session, when Steam reported one. */
  lastPlayed?: number
}

interface SteamLuaApp {
  appId: string
  name?: string
}

/**
 * LuaTools, SteamTools, and their forks (BetterSteamTools and friends) hand
 * Steam an app by dropping a script into its config folder. Steam then lists,
 * downloads, and plays the app like an owned one, but no `appmanifest` exists
 * until it is installed — so without reading these files the app never shows
 * up in the library.
 */
const LUA_APP_DIRS = ['stplug-in', 'lua', 'stUI']

function readSteamLuaApps(steamPath: string): SteamLuaApp[] {
  const apps = new Map<string, SteamLuaApp>()
  const dirs = [
    ...LUA_APP_DIRS.map((name) => join(steamPath, 'config', name)),
    join(steamPath, 'steamapps')
  ]

  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    let files: string[]
    try {
      files = readdirSync(dir).filter((file) => /\.lua$/i.test(file))
    } catch {
      continue
    }
    for (const file of files) {
      // The script is named after the app it unlocks.
      const appId = /^(\d{2,12})\.lua$/i.exec(file)?.[1]
      if (!appId) continue
      let name: string | undefined
      try {
        const head = readFileSync(join(dir, file), 'utf8').slice(0, 4000)
        const header = new RegExp(`^--\\s*${appId}\\s*-\\s*(.+?)\\s*$`, 'm').exec(head)
        if (header?.[1]) name = header[1].trim()
      } catch {
        // Unreadable script: the store lookup below can still name the app.
      }
      const previous = apps.get(appId)
      if (!previous || (!previous.name && name)) apps.set(appId, { appId, name: name ?? previous?.name })
    }
  }
  return [...apps.values()]
}

/** Store API name for a script that carried no header comment. */
async function fetchSteamAppName(appId: string): Promise<string | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await net.fetch(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=basic&l=en`,
      { signal: controller.signal, headers: { 'User-Agent': EPIC_USER_AGENT } }
    )
    if (!response.ok) return undefined
    const payload = (await response.json()) as Record<
      string,
      { success?: boolean; data?: { name?: string; type?: string } }
    >
    const entry = payload[appId]
    if (!entry?.success || !entry.data?.name) return undefined
    // Depots and DLC aren't entries of their own.
    if (entry.data.type && entry.data.type !== 'game' && entry.data.type !== 'software') {
      return undefined
    }
    return entry.data.name.trim() || undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

async function luaAppEntries(apps: SteamLuaApp[]): Promise<ScannedGame[]> {
  if (apps.length === 0) return []
  const cacheFile = join(dataDir(), 'steam-lua-names.json')
  const cached = readJsonFile<Record<string, string>>(cacheFile) ?? {}
  let fetched = 0
  const games: ScannedGame[] = []

  for (const app of apps) {
    let name: string | undefined = app.name ?? cached[app.appId]
    if (!name && fetched < 8) {
      fetched += 1
      name = await fetchSteamAppName(app.appId)
      if (name) cached[app.appId] = name
    }
    if (!name) continue
    games.push({
      source: 'steam',
      storeId: app.appId,
      name,
      storeUrl: `https://store.steampowered.com/app/${app.appId}/`,
      storeLabel: 'Steam',
      installed: false,
      imageUrl: steamCoverUrl(app.appId)
    })
  }

  try {
    writeFileSync(cacheFile, JSON.stringify(cached, null, 2))
  } catch {
    // A missing cache only costs another lookup next scan.
  }
  return games
}

async function scanSteamOwned(
  steamPath: string,
  apiKey: string,
  installedIds: Set<string>
): Promise<{ apps: ScannedGame[]; played: Map<string, SteamPlayed>; error?: string }> {
  if (!apiKey.trim()) return { apps: [], played: new Map() }
  const owned = await fetchSteamOwned(steamPath, apiKey)
  if (owned.error) return { apps: [], played: new Map(), error: owned.error }

  const played = new Map<string, SteamPlayed>()
  for (const game of owned.games) {
    const minutes = game.playtimeForever ?? 0
    const lastPlayed = game.lastPlayed ? game.lastPlayed * 1000 : undefined
    if (minutes > 0 || lastPlayed) {
      played.set(String(game.appid), { minutes, lastPlayed })
    }
  }

  const apps = owned.games
    .filter((game) => !installedIds.has(String(game.appid)))
    .filter(
      (game) =>
        !STEAM_APP_BLOCKLIST.has(String(game.appid)) &&
        !STEAM_NAME_BLOCKLIST.test(game.name) &&
        !/soundtrack|dedicated server|sdk|^steamworks/i.test(game.name)
    )
    .map((game) => ({
      source: 'steam' as const,
      storeId: String(game.appid),
      name: game.name,
      storeUrl: `https://store.steampowered.com/app/${game.appid}/`,
      storeLabel: 'Steam',
      installed: false,
      imageUrl: steamCoverUrl(String(game.appid))
    }))
  return { apps, played }
}

/**
 * Total playtime Steam itself keeps for the accounts that signed in on this PC
 * (`userdata/<id>/config/localconfig.vdf`). This is the only playtime source
 * that works without an API key, and it includes time played outside Harbor.
 */
function readSteamLocalPlaytime(steamPath: string | null): Map<string, SteamPlayed> {
  const playedByApp = new Map<string, SteamPlayed>()
  if (!steamPath) return playedByApp
  const userdata = join(steamPath, 'userdata')
  if (!existsSync(userdata)) return playedByApp

  let accounts: string[]
  try {
    accounts = readdirSync(userdata).filter((entry) => /^\d+$/.test(entry))
  } catch {
    return playedByApp
  }

  for (const account of accounts) {
    const file = join(userdata, account, 'config', 'localconfig.vdf')
    let text: string
    try {
      if (!existsSync(file) || statSync(file).size > 20 * 1024 * 1024) continue
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    // App blocks are flat, so each `"<appid>" { … }` can be read on its own.
    for (const block of text.matchAll(/"(\d{2,10})"\s*\{([^{}]*)\}/g)) {
      const minutesMatch = /"Playtime"\s+"(\d+)"/i.exec(block[2])
      const lastMatch = /"LastPlayed"\s+"(\d+)"/i.exec(block[2])
      const minutes = minutesMatch ? Number(minutesMatch[1]) : 0
      const lastPlayed = lastMatch ? Number(lastMatch[1]) * 1000 : undefined
      if (!Number.isFinite(minutes) && !lastPlayed) continue
      const previous = playedByApp.get(block[1])
      // Several accounts can share this PC; the largest values win.
      playedByApp.set(block[1], {
        minutes: Math.max(previous?.minutes ?? 0, Number.isFinite(minutes) ? minutes : 0),
        lastPlayed: Math.max(previous?.lastPlayed ?? 0, lastPlayed ?? 0) || undefined
      })
    }
  }
  return playedByApp
}

/** Hands Steam's counters to the playtime store. */
function applySteamPlaytime(played: Map<string, SteamPlayed>, games: StoredGame[]): void {
  if (played.size === 0) return
  const libraryIds = new Set(
    games
      .filter((game) => game.source === 'steam' && game.storeId)
      .map((game) => game.storeId as string)
  )
  for (const [appId, entry] of played) {
    if (!libraryIds.has(appId)) continue
    // Steam counts Harbor's `steam://` launches too, so this is the real total.
    setClientPlaytime(`steam:${appId}`, entry.minutes * 60, 'Steam', entry.lastPlayed)
  }
}

interface ArtBudget {
  /** Stop calling the Epic store after this timestamp so a scan can't hang. */
  deadline: number
}

interface CoverArt {
  coverFile?: string
  storeUrl?: string
  /** The art was landscape, so a portrait cover may still be found elsewhere. */
  wide?: boolean
}

/** Saves a composed cover and reports whether the source art was landscape. */
function saveArt(buffer: Buffer): { coverFile: string; wide: boolean } | undefined {
  const wide = isWideArt(buffer)
  const coverFile = saveCoverFromBuffer(buffer)
  return coverFile ? { coverFile, wide } : undefined
}

async function coverFor(game: ScannedGame, budget: ArtBudget): Promise<CoverArt> {
  if (game.source === 'steam') {
    const saved = await downloadSteamCover(game.storeId)
    return saved ? { ...saved, storeUrl: game.storeUrl } : { storeUrl: game.storeUrl }
  }

  if (game.source === 'xbox') {
    // The Store's poster is real box art; the package logo is a square fallback.
    if (game.storeId && Date.now() <= budget.deadline) {
      const product = await fetchXboxProduct(game.storeId)
      if (product?.posterUrl) {
        const buffer = await fetchBuffer(product.posterUrl)
        if (buffer) {
          const saved = saveArt(buffer)
          if (saved) return { ...saved, storeUrl: game.storeUrl }
        }
      }
    }
    if (game.coverPath && existsSync(game.coverPath)) {
      try {
        const saved = saveArt(readFileSync(game.coverPath))
        if (saved) return { ...saved, storeUrl: game.storeUrl }
      } catch {
        // Unreadable local logo: LaunchBox can still fill the cover by name.
      }
    }
    return { storeUrl: game.storeUrl }
  }

  if (game.coverUrl) {
    const buffer = await fetchBuffer(game.coverUrl)
    if (buffer) {
      const saved = saveArt(buffer)
      if (saved) return { ...saved, storeUrl: game.storeUrl }
    }
  }
  if (game.coverPath && existsSync(game.coverPath)) {
    try {
      const saved = saveArt(readFileSync(game.coverPath))
      if (saved) return { ...saved, storeUrl: game.storeUrl }
    } catch {
      // Unreadable local artwork: try the store catalog below.
    }
  }

  if (Date.now() > budget.deadline) return { storeUrl: game.storeUrl }
  const art = await fetchEpicStoreArt(game.name)
  const saved = art?.buffer ? saveArt(art.buffer) : undefined
  return {
    coverFile: saved?.coverFile,
    wide: saved?.wide,
    storeUrl: art?.slug ? `https://store.epicgames.com/en-US/p/${art.slug}` : game.storeUrl
  }
}

/** Extracts the icon for a discovered launcher game (once per entry). */
async function extractLauncherIcon(scanned: ScannedGame): Promise<string | undefined> {
  try {
    let image = null
    if (scanned.iconPath && existsSync(scanned.iconPath)) {
      image = nativeImage.createFromPath(scanned.iconPath)
    }
    if ((!image || image.isEmpty()) && scanned.exePath && existsSync(scanned.exePath)) {
      image = await app.getFileIcon(scanned.exePath, { size: 'large' })
    }
    if (!image || image.isEmpty()) return undefined
    return saveIconFromBuffer(image.toPNG())
  } catch {
    return undefined
  }
}

/** Reads launcher art from disk or the web, whichever `artSource` points at. */
async function readArtSource(source: string): Promise<Buffer | null> {
  if (/^https?:/i.test(source)) return fetchBuffer(source)
  try {
    return existsSync(source) ? readFileSync(source) : null
  } catch {
    return null
  }
}

/**
 * One-time rebuild for covers composed by an older pipeline. Launcher entries
 * are re-composed from the art they were built from (their pack/custom icon or
 * store art); everything else is only rewritten when its cached file isn't a
 * clean 2:3 card yet. Never touches the network unless the source is a URL.
 */
async function upgradeCovers(games: StoredGame[]): Promise<number> {
  let rebuilt = 0
  for (const game of games) {
    if (game.coverVersion === COVER_VERSION) continue
    let source = game.artSource ? await readArtSource(game.artSource) : null
    let composed: string | undefined
    if (source) {
      composed = saveCoverFromBuffer(source)
    } else if (game.coverFile && !isCurrentCover(game.coverFile)) {
      composed = recomposeCover(game.coverFile)
    }
    if (composed) {
      removeIcon(game.coverFile)
      game.coverFile = composed
      rebuilt += 1
    }
    game.coverVersion = COVER_VERSION
  }
  return rebuilt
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
  const xbox = await scanXbox()
  if (xbox.error) errors.push(xbox.error)

  const xboxGames: ScannedGame[] = xbox.apps.map((app) => ({
    source: 'xbox' as const,
    storeId: app.storeId ?? app.identityName,
    name: app.name,
    installPath: app.installPath,
    storeLabel: 'Xbox',
    storeUrl: app.storeId ? `https://apps.microsoft.com/detail/${app.storeId}` : undefined,
    launchTarget: app.launchTarget,
    installed: true,
    coverPath: app.coverPath
  }))

  const xboxOwned = await scanXboxOwned(
    new Set(xboxGames.map((game) => game.storeId)),
    new Set(xboxGames.map((game) => normalizedName(game.name)))
  )
  if (xboxOwned.error) errors.push(xboxOwned.error)
  const xboxOwnedGames: ScannedGame[] = xboxOwned.games.map((game) => ({
    source: 'xbox' as const,
    storeId: game.productId,
    name: game.title,
    storeLabel: 'Xbox',
    storeUrl: `https://apps.microsoft.com/detail/${game.productId}`,
    description: game.description,
    installed: false,
    imageUrl: game.posterUrl
  }))

  // Paused or broken Xbox installs: show them as installable so they can be
  // repaired, instead of leaving the game invisible.
  const knownXboxIds = new Set([
    ...xboxGames.map((game) => game.storeId),
    ...xboxOwnedGames.map((game) => game.storeId)
  ])
  const xboxPartialGames: ScannedGame[] = []
  for (const entry of xbox.partial) {
    if (!entry.storeId || knownXboxIds.has(entry.storeId)) continue
    // The store product still exists, so reuse its poster and blurb.
    const product = await fetchXboxProduct(entry.storeId).catch(() => null)
    xboxPartialGames.push({
      source: 'xbox' as const,
      storeId: entry.storeId,
      name: entry.name,
      storeLabel: 'Xbox',
      storeUrl: `https://apps.microsoft.com/detail/${entry.storeId}`,
      description: product?.description,
      imageUrl: product?.posterUrl,
      installed: false,
      repair: true
    })
  }

  const other = await scanOtherLaunchers()
  errors.push(...other.errors)
  const launcherGames: ScannedGame[] = other.games.map((game) => ({
    source: 'launcher' as const,
    storeId: game.storeId,
    name: game.name,
    installPath: game.installPath,
    exePath: game.exePath,
    iconPath: game.iconPath,
    coverPath: game.coverPath,
    launchTarget: game.launchUri,
    launchArgs: game.launchArgs,
    description: game.description,
    storeLabel: game.storeLabel,
    installed: true,
    coverUrl: game.coverUrl
  }))

  const installedGames = [...steam.apps, ...epic.installed, ...xboxGames, ...launcherGames]
  const installedKeys = new Set(
    installedGames.map((game) => entryKey(game.source, game.storeId))
  )

  const steamOwned = steam.steamPath
    ? await scanSteamOwned(
        steam.steamPath,
        settings.steamApiKey,
        new Set(steam.apps.map((game) => game.storeId))
      )
    : { apps: [], played: new Map<string, SteamPlayed>() }
  if (steamOwned.error) errors.push(steamOwned.error)

  const ownedGames = [
    ...steamOwned.apps,
    ...epic.owned,
    ...xboxOwnedGames,
    ...xboxPartialGames
  ]

  // Apps added through LuaTools / SteamTools: Steam lists them as if owned, so
  // Harbor does too, and their playtime then arrives like any other Steam app.
  if (steam.steamPath) {
    const known = new Set([
      ...installedKeys,
      ...ownedGames.map((game) => entryKey(game.source, game.storeId))
    ])
    const luaApps = readSteamLuaApps(steam.steamPath).filter(
      (app) => !known.has(`steam:${app.appId}`)
    )
    ownedGames.push(...(await luaAppEntries(luaApps)))
  }

  const ownedKeys = new Set(ownedGames.map((game) => entryKey(game.source, game.storeId)))

  // Fill in content types for Steam apps the cache has not seen yet. This is
  // time-boxed, so a big library fills in over a couple of scans.
  await enrichSteamKinds(
    [...installedGames, ...ownedGames]
      .filter((game) => game.source === 'steam' && game.storeId)
      .map((game) => ({ storeId: game.storeId as string, name: game.name }))
  )

  let added = 0
  let updated = 0

  // Keep the installed flag in step with what the launchers report.
  for (const existing of games) {
    if (
      (existing.source !== 'steam' &&
        existing.source !== 'epic' &&
        existing.source !== 'xbox') ||
      !existing.storeId
    ) {
      continue
    }
    const key = entryKey(existing.source, existing.storeId)
    if (installedKeys.has(key)) {
      if (existing.installed === false) {
        existing.installed = true
        updated += 1
      }
    } else if (ownedKeys.has(key)) {
      if (existing.installed !== false) {
        existing.installed = false
        updated += 1
      }
    }
  }

  const pendingInstalled = installedGames.filter(
    (game) => !ignored.has(entryKey(game.source, game.storeId))
  )

  for (const scanned of pendingInstalled) {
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
      if (scanned.namespaceId && existing.namespaceId !== scanned.namespaceId) {
        existing.namespaceId = scanned.namespaceId
        dirty = true
      }
      if (scanned.itemId && existing.itemId !== scanned.itemId) {
        existing.itemId = scanned.itemId
        dirty = true
      }
      if (scanned.installPath && existing.installPath !== scanned.installPath) {
        existing.installPath = scanned.installPath
        dirty = true
      }
      if (scanned.launchTarget && existing.launchTarget !== scanned.launchTarget) {
        existing.launchTarget = scanned.launchTarget
        dirty = true
      }
      if (
        scanned.launchArgs &&
        JSON.stringify(existing.launchArgs ?? []) !== JSON.stringify(scanned.launchArgs)
      ) {
        existing.launchArgs = scanned.launchArgs
        dirty = true
      }
      if (scanned.exePath && existing.exePath !== scanned.exePath) {
        existing.exePath = scanned.exePath
        dirty = true
      }
      const launcherArtSource =
        scanned.source === 'launcher' ? (scanned.coverPath ?? scanned.coverUrl) : undefined
      const artChanged =
        scanned.source === 'launcher' &&
        Boolean(launcherArtSource) &&
        existing.artSource !== launcherArtSource
      if (scanned.iconFile && !existing.iconFile) {
        existing.iconFile = scanned.iconFile
        dirty = true
      }
      if (artChanged && scanned.iconPath) {
        // The pack/custom icon behind the card art changed; replace the cached icon too.
        const iconFile = await extractLauncherIcon(scanned)
        if (iconFile) {
          removeIcon(existing.iconFile)
          existing.iconFile = iconFile
          dirty = true
        }
      }
      if (!existing.iconFile && scanned.source === 'launcher') {
        const iconFile = await extractLauncherIcon(scanned)
        if (iconFile) {
          existing.iconFile = iconFile
          dirty = true
        }
      }
      if (existing.installed === false) {
        existing.installed = true
        dirty = true
      }
      if (!existing.store) {
        existing.store = scanned.storeLabel
        dirty = true
      }
      if (scanned.source === 'launcher' && scanned.name !== existing.name) {
        // Keep custom renames, but let the launcher's own display name replace
        // the folder-derived name used on first import.
        const folderName = basename(existing.installPath ?? '')
        const loose = (value: string): string =>
          value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
        if (!existing.name || loose(existing.name) === loose(folderName)) {
          existing.name = scanned.name
          dirty = true
        }
      }
      if (!existing.description && scanned.description) {
        existing.description = scanned.description
        dirty = true
      }
      const kind = resolveKind(scanned.source, scanned.storeId, scanned.name)
      if (existing.kind !== kind) {
        existing.kind = kind
        dirty = true
      }
      if (
        !existing.coverFile ||
        isWideCover(existing.coverFile) ||
        artChanged ||
        (!existing.storeUrl && scanned.source !== 'launcher')
      ) {
        const art = await coverFor(scanned, budget)
        if (
          art.coverFile &&
          (!existing.coverFile || isWideCover(existing.coverFile) || artChanged)
        ) {
          removeIcon(existing.coverFile)
          existing.coverFile = art.coverFile
          existing.coverWide = art.wide || undefined
          if (launcherArtSource) existing.artSource = launcherArtSource
          existing.coverVersion = COVER_VERSION
          dirty = true
        } else if (existing.coverFile && isWideCover(existing.coverFile)) {
          // No official replacement: recompose the wide art we already have.
          const composed = recomposeCover(existing.coverFile)
          if (composed) {
            removeIcon(existing.coverFile)
            existing.coverFile = composed
            existing.coverVersion = COVER_VERSION
            dirty = true
          }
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
      namespaceId: scanned.namespaceId,
      itemId: scanned.itemId,
      launchTarget: scanned.launchTarget,
      launchArgs: scanned.launchArgs,
      installPath: scanned.installPath,
      exePath: scanned.exePath,
      iconFile:
        scanned.iconFile ??
        (scanned.source === 'launcher' ? await extractLauncherIcon(scanned) : undefined),
      store: scanned.storeLabel,
      kind: resolveKind(scanned.source, scanned.storeId, scanned.name),
      storeUrl: scanned.storeUrl ?? art.storeUrl,
      description: scanned.description,
      coverFile: art.coverFile,
      coverVersion: art.coverFile ? COVER_VERSION : undefined,
      coverWide: art.wide || undefined,
      artSource: scanned.source === 'launcher' ? (scanned.coverPath ?? scanned.coverUrl) : undefined,
      installed: true,
      addedAt: Date.now()
    })
    added += 1
  }

  // Owned-but-not-installed entries. These never overwrite installed entries:
  // they are keyed by store id and skipped when a matching game already exists.
  const existingNames = new Set(games.map((game) => normalizedName(game.name)))
  for (const scanned of ownedGames) {
    if (ignored.has(entryKey(scanned.source, scanned.storeId))) continue
    const known = games.find(
      (game) => game.source === scanned.source && game.storeId === scanned.storeId
    )
    if (known) {
      // Keeps stored remote art in step with the store (and repairs older rows).
      if (scanned.imageUrl && known.imageUrl !== scanned.imageUrl) {
        known.imageUrl = scanned.imageUrl
        updated += 1
      }
      if (!known.description && scanned.description) {
        known.description = scanned.description
        updated += 1
      }
      const kind = resolveKind(scanned.source, scanned.storeId, scanned.name)
      if (known.kind !== kind) {
        known.kind = kind
        updated += 1
      }
      continue
    }
    if (!scanned.repair && existingNames.has(normalizedName(scanned.name))) continue

    games.push({
      id: randomUUID(),
      name: scanned.name,
      source: scanned.source,
      storeId: scanned.storeId,
      namespaceId: scanned.namespaceId,
      itemId: scanned.itemId,
      store: scanned.storeLabel,
      kind: resolveKind(scanned.source, scanned.storeId, scanned.name),
      storeUrl: scanned.storeUrl,
      description: scanned.description,
      installed: false,
      imageUrl: scanned.imageUrl,
      addedAt: Date.now()
    })
    existingNames.add(normalizedName(scanned.name))
    added += 1
  }

  // Rebuild covers left behind by an older compositor: launcher art is
  // re-composed from its own source, other entries only when their cached file
  // isn't already a clean 2:3 card. No network calls happen here.
  const rebuilt = await upgradeCovers(games)
  updated += rebuilt

  if (added > 0 || updated > 0) writeGames(games)

  // Fill any cover the store launchers could not provide, if the LaunchBox index
  // has been downloaded.
  await fillMissingBoxArtQuiet()
  const finalGames = readGames()
  registerAmbientGames(finalGames)

  // Steam's counter is authoritative for Steam titles (it also counts launches
  // started outside Harbor). API values win over the client's local file.
  const steamPlayed = readSteamLocalPlaytime(steam.steamPath)
  for (const [appId, entry] of steamOwned.played ?? new Map<string, SteamPlayed>()) {
    const previous = steamPlayed.get(appId)
    steamPlayed.set(appId, {
      minutes: Math.max(previous?.minutes ?? 0, entry.minutes),
      lastPlayed: Math.max(previous?.lastPlayed ?? 0, entry.lastPlayed ?? 0) || undefined
    })
  }
  applySteamPlaytime(steamPlayed, finalGames)
  // GOG Galaxy and the MultiMC family report their own playtime locally too.
  await importLauncherPlaytime(finalGames)

  const result: StoreScanSummary = {
    steam: steam.apps.length,
    epic: epic.installed.length,
    xbox: xboxGames.length,
    launchers: other.launchers,
    owned: ownedGames.length,
    added,
    updated,
    hidden: ignored.size,
    errors,
    games: finalGames.map(toGame)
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
