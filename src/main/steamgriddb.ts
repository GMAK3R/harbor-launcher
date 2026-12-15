import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { net } from 'electron'
import { dataDir, getSettings } from './store'
import { nameVariants, titleScore } from './titles'
import type { SteamGridDbStatus } from '../shared/types'

/**
 * Box art from SteamGridDB.
 *
 * SteamGridDB is the community's go-to for PC covers: its "grids" are 600x900
 * (2:3) images, exactly the shape of a Library card, and it carries user-made
 * covers for games that never shipped on Steam.
 *
 * The API needs a personal key, but only a key — sign in with Steam at
 * https://www.steamgriddb.com/profile/preferences/api and press *Generate API
 * key*. Requests then go to `https://www.steamgriddb.com/api/v2` with
 * `Authorization: Bearer <key>`.
 */

const API = 'https://www.steamgriddb.com/api/v2'
const USER_AGENT = 'Harbor Launcher'
/** SteamGridDB asks clients to stay around 2 requests per second. */
const MIN_GAP_MS = 450
/** Good matches stay fresh for a month; misses are retried sooner. */
const HIT_TTL = 30 * 24 * 60 * 60 * 1000
const MISS_TTL = 3 * 24 * 60 * 60 * 1000
const MAX_ENTRIES = 1200
/** The card shape first, then the other common Steam grid sizes. */
const DIMENSIONS = ['600x900', '660x930', '1024x1536', '342x482']

function key(): string {
  try {
    return (getSettings().steamGridDbKey ?? '').trim()
  } catch {
    return ''
  }
}

export function steamGridDbConfigured(): boolean {
  return key().length > 0
}

/* ------------------------------------------------------------------ network */

let lastRequestAt = 0
let queue: Promise<unknown> = Promise.resolve()

function schedule<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastRequestAt)
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastRequestAt = Date.now()
    return task()
  })
  queue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

interface Reply {
  status: number
  body: string
}

async function get(url: string, token: string): Promise<Reply | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT
      }
    })
    return { status: response.status, body: await response.text() }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/* -------------------------------------------------------------------- cache */

interface CacheEntry {
  at: number
  url: string | null
}

interface CacheFile {
  version: 1
  entries: Record<string, CacheEntry>
}

function cachePath(): string {
  const dir = dataDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'steamgriddb-cache.json')
}

function readCache(): CacheFile {
  try {
    const parsed = JSON.parse(readFileSync(cachePath(), 'utf8')) as CacheFile
    if (parsed && parsed.version === 1 && parsed.entries) return parsed
  } catch {
    // Missing or unreadable cache simply starts over.
  }
  return { version: 1, entries: {} }
}

function writeCache(cache: CacheFile): void {
  const keys = Object.keys(cache.entries)
  if (keys.length > MAX_ENTRIES) {
    keys
      .sort((a, b) => (cache.entries[a]?.at ?? 0) - (cache.entries[b]?.at ?? 0))
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach((entry) => delete cache.entries[entry])
  }
  try {
    writeFileSync(cachePath(), JSON.stringify(cache), 'utf8')
  } catch {
    // A cache write failure should never break a lookup.
  }
}

export function clearSteamGridDbCache(): void {
  writeCache({ version: 1, entries: {} })
}

/* ------------------------------------------------------------------ lookups */

interface SearchHit {
  id: number
  name: string
}

interface GridHit {
  url?: string
  score?: number
  width?: number
  height?: number
  dimensions?: { width?: number; height?: number }
}

function parseHits<T>(body: string): T[] {
  try {
    const parsed = JSON.parse(body) as { success?: boolean; data?: T[] }
    return Array.isArray(parsed.data) ? parsed.data : []
  } catch {
    return []
  }
}

async function search(term: string): Promise<SearchHit[]> {
  const token = key()
  if (!token) return []
  const reply = await schedule(() =>
    get(`${API}/search/autocomplete/${encodeURIComponent(term)}`, token)
  )
  if (!reply || reply.status !== 200) return []
  return parseHits<SearchHit>(reply.body).filter(
    (hit) => typeof hit.id === 'number' && typeof hit.name === 'string'
  )
}

async function gridUrl(gameId: number): Promise<string | null> {
  const token = key()
  if (!token) return null
  for (const dimensions of DIMENSIONS) {
    const query = `dimensions=${dimensions}&types=static&nsfw=false&humor=false&epilepsy=false`
    const reply = await schedule(() => get(`${API}/grids/game/${gameId}?${query}`, token))
    if (!reply) return null
    if (reply.status !== 200) continue
    const grids = parseHits<GridHit>(reply.body).filter((grid) => Boolean(grid.url))
    if (grids.length === 0) continue
    grids.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    return grids[0].url ?? null
  }
  return null
}

/**
 * The best 600x900 cover SteamGridDB has for a title, cached on disk. Returns
 * null when no key is saved, the key is rejected, or nothing matches.
 */
export async function steamGridDbCoverUrl(name: string): Promise<string | null> {
  const title = name.trim()
  if (!title || !steamGridDbConfigured()) return null

  const cacheKey = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!cacheKey) return null

  const cached = readCache().entries[cacheKey]
  if (cached) {
    const ttl = cached.url ? HIT_TTL : MISS_TTL
    if (Date.now() - cached.at < ttl) return cached.url
  }

  let found: string | null = null
  for (const variant of nameVariants(title)) {
    const hits = await search(variant)
    if (hits.length === 0) continue
    let best: SearchHit | null = null
    let bestScore = 0
    for (const hit of hits) {
      const score = Math.max(titleScore(title, hit.name), titleScore(variant, hit.name))
      if (score > bestScore) {
        bestScore = score
        best = hit
      }
    }
    if (!best || bestScore < 0.6) continue
    found = await gridUrl(best.id)
    if (found) break
  }

  const cache = readCache()
  cache.entries[cacheKey] = { at: Date.now(), url: found }
  writeCache(cache)
  return found
}

/** Settings uses this to tell the user whether their SteamGridDB key works. */
export async function testSteamGridDbKey(): Promise<SteamGridDbStatus> {
  const token = key()
  const cached = Object.keys(readCache().entries).length
  if (!token) {
    return { configured: false, connected: false, cached, error: null }
  }
  const reply = await schedule(() => get(`${API}/search/autocomplete/portal`, token))
  if (!reply) {
    return { configured: true, connected: false, cached, error: 'Could not reach SteamGridDB.' }
  }
  if (reply.status === 401 || reply.status === 403) {
    return {
      configured: true,
      connected: false,
      cached,
      error: 'SteamGridDB rejected this key.'
    }
  }
  if (reply.status !== 200) {
    return {
      configured: true,
      connected: false,
      cached,
      error: `SteamGridDB answered ${reply.status}.`
    }
  }
  return { configured: true, connected: true, cached, error: null }
}
