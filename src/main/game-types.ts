import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { net } from 'electron'
import { dataDir } from './store'
import type { GameKind } from '../shared/types'

/**
 * Steam (and other launchers) mix games with demos, dedicated servers, tools and
 * soundtracks. The Library offers a type filter per launcher, so every entry
 * carries a kind: resolved from a cache, Steam's store catalogue, or - when
 * neither knows yet - from the app name.
 */

const CACHE_FILE = 'game-types.json'
const STORE_LOOKUP_BUDGET_MS = 8000
const LOOKUP_CONCURRENCY = 4

type KindCache = Record<string, GameKind>

let cache: KindCache | null = null

function cachePath(): string {
  return join(dataDir(), CACHE_FILE)
}

function loadCache(): KindCache {
  if (cache) return cache
  try {
    cache = JSON.parse(readFileSync(cachePath(), 'utf8')) as KindCache
  } catch {
    cache = {}
  }
  return cache
}

function saveCache(): void {
  if (!cache) return
  try {
    writeFileSync(cachePath(), JSON.stringify(cache))
  } catch {
    // The cache is an optimisation; a failed write only costs a refetch.
  }
}

const TOOL_APP_IDS = new Set([
  '228980', // Steamworks Common Redistributables
  '250820', // SteamVR
  '431960', // Wallpaper Engine
  '1070560', // Steam Linux Runtime
  '1391110', // Steam Linux Runtime 2.0
  '1493710', // Proton Experimental
  '1887720', // Proton 7.0
  '2348590' // Proton 8.0
])

const SERVER_PATTERN = /\bdedicated server\b|\bdedicated-server\b|\bserver\b$|\bsteamcmd\b|\bsrcds\b/i
const DEMO_PATTERN = /\bdemo\b|\bplaytest\b|\bopen beta\b|\bbeta test\b/i
const TOOL_PATTERN =
  /\bwallpaper engine\b|\bsteamvr\b|\bproton\b|\bsdk\b|\bsource filmmaker\b|\bblender\b|\bsoftware\b|\btool\b|\bdedicated server\b/i
const SOUNDTRACK_PATTERN = /\bsoundtrack\b|\bost\b|\bdigital artbook\b|\bartbook\b|\bdigital content\b/i

/** Best guess from the title, used until the store catalogue answers. */
export function guessKind(name: string, storeId?: string): GameKind {
  if (storeId && TOOL_APP_IDS.has(storeId)) return 'tool'
  if (SOUNDTRACK_PATTERN.test(name)) return 'soundtrack'
  if (DEMO_PATTERN.test(name)) return 'demo'
  if (SERVER_PATTERN.test(name)) return 'server'
  if (TOOL_PATTERN.test(name)) return 'tool'
  return 'game'
}

function kindFromSteamType(type: string): GameKind | null {
  switch (type.toLowerCase()) {
    case 'game':
      return 'game'
    case 'demo':
      return 'demo'
    case 'software':
    case 'tool':
      return 'tool'
    case 'music':
      return 'soundtrack'
    case 'video':
    case 'dlc':
    case 'hardware':
      return 'other'
    default:
      return null
  }
}

function cacheKey(source: string, storeId: string): string {
  return `${source}:${storeId}`
}

export function getCachedKind(source: string, storeId: string | undefined): GameKind | null {
  if (!storeId) return null
  const entry = loadCache()[cacheKey(source, storeId)]
  return entry ?? null
}

export function rememberKind(source: string, storeId: string | undefined, kind: GameKind): void {
  if (!storeId) return
  const map = loadCache()
  if (map[cacheKey(source, storeId)] === kind) return
  map[cacheKey(source, storeId)] = kind
  saveCache()
}

/** Resolves an entry's kind: cached catalogue type first, then the name. */
export function resolveKind(
  source: string,
  storeId: string | undefined,
  name: string
): GameKind {
  return getCachedKind(source, storeId) ?? guessKind(name, storeId)
}

async function fetchSteamType(appId: string, signal: AbortSignal): Promise<GameKind | null> {
  try {
    const response = await net.fetch(
      `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&filters=basic&l=english`,
      { signal }
    )
    if (!response.ok) return null
    const payload = (await response.json()) as Record<
      string,
      { success?: boolean; data?: { type?: string } }
    >
    const type = payload?.[appId]?.data?.type
    return type ? kindFromSteamType(type) : null
  } catch {
    return null
  }
}

/**
 * Looks up the store type for Steam apps that are not in the cache yet. Runs in
 * the background of a scan with a time budget, so a large library fills in over
 * a couple of scans instead of blocking one.
 */
export async function enrichSteamKinds(
  apps: { storeId: string; name: string }[]
): Promise<void> {
  const map = loadCache()
  const pending = apps
    .filter((app) => app.storeId && !map[cacheKey('steam', app.storeId)])
    .map((app) => app.storeId)
    .filter((id, index, list) => list.indexOf(id) === index)

  if (pending.length === 0) return

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STORE_LOOKUP_BUDGET_MS)
  let index = 0

  const worker = async (): Promise<void> => {
    while (index < pending.length && !controller.signal.aborted) {
      const appId = pending[index]
      index += 1
      const kind = await fetchSteamType(appId, controller.signal)
      if (kind) rememberKind('steam', appId, kind)
    }
  }

  try {
    await Promise.all(Array.from({ length: LOOKUP_CONCURRENCY }, () => worker()))
  } finally {
    clearTimeout(timer)
  }
}
