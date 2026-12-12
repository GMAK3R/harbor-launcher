import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { net } from 'electron'
import { dataDir } from './store'
import type { GameKind } from '../shared/types'

/**
 * Steam (and other launchers) mix games with demos, betas, dedicated servers,
 * tools and soundtracks. Every Library entry carries a kind so the type filter
 * works on any PC:
 *
 *  1. a manual choice made in the Library always wins;
 *  2. names that are structurally a demo/beta/server/tool/soundtrack win over
 *     the store type, because Steam files betas and playtests as "game";
 *  3. the store catalogue's own type;
 *  4. otherwise it is a game.
 */

const CACHE_FILE = 'game-types.json'
const STORE_LOOKUP_BUDGET_MS = 12000
const LOOKUP_CONCURRENCY = 4

interface KindFile {
  version: number
  /** Types learned from the store catalogue. */
  auto: Record<string, GameKind>
  /** Types the user picked by hand; never overwritten by a scan. */
  manual: Record<string, GameKind>
}

let cache: KindFile | null = null

function cachePath(): string {
  return join(dataDir(), CACHE_FILE)
}

function loadCache(): KindFile {
  if (cache) return cache
  try {
    const raw = JSON.parse(readFileSync(cachePath(), 'utf8')) as Partial<KindFile> &
      Record<string, GameKind>
    if (raw && typeof raw === 'object' && raw.auto) {
      cache = { version: 2, auto: raw.auto ?? {}, manual: raw.manual ?? {} }
    } else {
      // Older builds stored a flat { "steam:570": "game" } map.
      cache = { version: 2, auto: (raw as Record<string, GameKind>) ?? {}, manual: {} }
    }
  } catch {
    cache = { version: 2, auto: {}, manual: {} }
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

function cacheKey(source: string, storeId: string): string {
  return `${source}:${storeId}`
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

// Structural markers. These describe what an app *is*, so they beat the store
// type (Valve lists betas and playtests as ordinary games).
const SOUNDTRACK_PATTERN =
  /\bsoundtrack\b|\bost\b|\bdigital (deluxe )?(art ?book|artbook)\b|\bartbook\b|\bdigital content\b|\bsound ?track\b/i
const DEMO_PATTERN =
  /\bdemo\b|\bdémo\b|\bдемо\b|\bplaytest\b|\bplay test\b|\bopen beta\b|\bbeta test\b|\bclosed beta\b|\btechnical (test|alpha)\b|\balpha test\b|\bpreview build\b/i
const SERVER_PATTERN =
  /\bdedicated server\b|\bdedicated-server\b|\bserver\b$|\bserver\b\s*[\[(]|\bsteamcmd\b|\bsrcds\b|\bheadless server\b/i
const TOOL_PATTERN =
  /\bwallpaper engine\b|\bsteamvr\b|\bsteamworks\b|\bproton\b|\bsdk\b|\bsource filmmaker\b|\bblender\b|\bsoftware\b|\btool\b|\bdedicated server\b|\bserver manager\b/i

/** Kind implied by the name alone, or null when the name says nothing. */
export function structuralKind(name: string, storeId?: string): GameKind | null {
  if (storeId && TOOL_APP_IDS.has(storeId)) return 'tool'
  if (SOUNDTRACK_PATTERN.test(name)) return 'soundtrack'
  if (DEMO_PATTERN.test(name)) return 'demo'
  if (SERVER_PATTERN.test(name)) return 'server'
  if (TOOL_PATTERN.test(name)) return 'tool'
  return null
}

function kindFromSteamType(type: string): GameKind | null {
  switch (type.toLowerCase()) {
    case 'game':
      return 'game'
    case 'demo':
      return 'demo'
    case 'software':
    case 'tool':
    case 'application':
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

function cachedAuto(source: string, storeId: string | undefined): GameKind | null {
  if (!storeId) return null
  return loadCache().auto[cacheKey(source, storeId)] ?? null
}

export function getManualKind(source: string, storeId: string | undefined): GameKind | null {
  if (!storeId) return null
  return loadCache().manual[cacheKey(source, storeId)] ?? null
}

/** Records a type the user picked, and clears it when `kind` is null. */
export function setKindOverride(
  source: string,
  storeId: string | undefined,
  kind: GameKind | null
): void {
  if (!storeId) return
  const file = loadCache()
  const key = cacheKey(source, storeId)
  if (kind) file.manual[key] = kind
  else delete file.manual[key]
  saveCache()
}

export function rememberKind(source: string, storeId: string | undefined, kind: GameKind): void {
  if (!storeId) return
  const file = loadCache()
  const key = cacheKey(source, storeId)
  if (file.manual[key]) return
  if (file.auto[key] === kind) return
  file.auto[key] = kind
  saveCache()
}

/** Manual choice, then the name, then the catalogue, then a plain game. */
export function resolveKind(
  source: string,
  storeId: string | undefined,
  name: string
): GameKind {
  return (
    getManualKind(source, storeId) ??
    structuralKind(name, storeId) ??
    cachedAuto(source, storeId) ??
    'game'
  )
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
 * Looks up store types for Steam apps that have neither a manual type nor a
 * name that already answers the question. Time-boxed so a large library fills
 * in over a couple of scans instead of blocking one.
 */
export async function enrichSteamKinds(
  apps: { storeId: string; name: string }[]
): Promise<void> {
  const file = loadCache()
  const pending = apps
    .filter((app) => app.storeId)
    .filter((app) => {
      const key = cacheKey('steam', app.storeId)
      if (file.manual[key] || file.auto[key]) return false
      // The name already classifies it; no lookup needed.
      return structuralKind(app.name, app.storeId) === null
    })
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
