import { net } from 'electron'
import fs from 'fs'
import { join } from 'path'
import { fitSquare, steamCapsule, steamHeader } from './art-url'
import { lookupLaunchBoxArt } from './launchbox'
import { playtimeKey, type PlaytimeGame } from './playtime'
import { dataDir } from './store'

/**
 * Public art for the Discord card.
 *
 * Store games already carry a cover URL, but a hand-added executable only has
 * a local image — which Discord can't fetch. This looks the game up by name in
 * Steam's public store search (the same catalogue Discord-style cards expect)
 * and falls back to the LaunchBox Games Database, caching the answer so each
 * game is resolved once.
 */

const CACHE_FILE = 'discord-art.json'
const SEARCH_TIMEOUT_MS = 8000
const HEAD_TIMEOUT_MS = 5000
/** A game with no art is retried after this long. */
const MISS_TTL_MS = 6 * 60 * 60 * 1000
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000

interface ArtEntry {
  /** Resolved image URL, or empty when nothing matched. */
  url: string
  at: number
}

/** Bumped when the URL shape changes, so old entries are re-resolved. */
const CACHE_VERSION = 3

interface ArtFile {
  version: number
  games: Record<string, ArtEntry>
}

let cache: ArtFile | null = null

function cachePath(): string {
  return join(dataDir(), CACHE_FILE)
}

function readCache(): ArtFile {
  if (cache) return cache
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath(), 'utf8')) as Partial<ArtFile>
    cache =
      raw &&
      typeof raw === 'object' &&
      raw.version === CACHE_VERSION &&
      raw.games &&
      typeof raw.games === 'object'
        ? { version: CACHE_VERSION, games: raw.games }
        : { version: CACHE_VERSION, games: {} }
  } catch {
    cache = { version: CACHE_VERSION, games: {} }
  }
  return cache
}

function writeCache(): void {
  const file = readCache()
  const cutoff = Date.now() - MAX_AGE_MS
  for (const [key, entry] of Object.entries(file.games)) {
    if (!entry || entry.at < cutoff) delete file.games[key]
  }
  try {
    fs.writeFileSync(cachePath(), JSON.stringify(file, null, 2), 'utf8')
  } catch {
    // A missing cache only costs another lookup next launch.
  }
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}


/** Cheap "does this URL resolve" check so Discord never gets a broken image. */
async function reachable(url: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HEAD_TIMEOUT_MS)
  try {
    const response = await net.fetch(url, { method: 'HEAD', signal: controller.signal })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** Art the entry already knows about: cached store covers and Steam ids. */
function directArt(game: PlaytimeGame): string | undefined {
  if (game.imageUrl && /^https?:\/\//i.test(game.imageUrl)) return game.imageUrl
  if (game.source === 'steam' && game.storeId) return steamCapsule(game.storeId)
  const fromStoreUrl = game.storeUrl ? /\/app\/(\d+)/i.exec(game.storeUrl) : null
  if (fromStoreUrl) return steamCapsule(fromStoreUrl[1])
  return undefined
}

async function steamSearchArt(name: string): Promise<string | undefined> {
  const target = normalizeName(name)
  if (target.length < 3) return undefined
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS)
  try {
    const response = await net.fetch(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}` +
        '&cc=US&l=english',
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Harbor launcher (Rich Presence art lookup)' }
      }
    )
    if (!response.ok) return undefined
    const payload = (await response.json()) as {
      items?: Array<{ id?: number; name?: string; type?: string }>
    }
    const items = (payload.items ?? []).filter(
      (item) => item.id && item.name && (!item.type || item.type === 'app')
    )
    const exact = items.find((item) => normalizeName(item.name as string) === target)
    const loose =
      exact ??
      items
        .filter((item) => {
          const candidate = normalizeName(item.name as string)
          return candidate.startsWith(`${target} `) || target.startsWith(`${candidate} `)
        })
        .sort((a, b) => (a.name as string).length - (b.name as string).length)[0]
    if (!loose?.id) return undefined

    const appId = String(loose.id)
    // Prefer the portrait capsule; some older apps only have the header.
    if (await reachable(steamCapsule(appId))) return steamCapsule(appId)
    if (await reachable(steamHeader(appId))) return steamHeader(appId)
    return steamCapsule(appId)
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Resolves the image Discord should show for a game, or undefined when there
 * is nothing better than Harbor's own logo.
 */
export async function resolvePresenceArt(game: PlaytimeGame): Promise<string | undefined> {
  const key = playtimeKey(game)
  const cached = readCache().games[key]
  if (cached) {
    // Raw URLs are cached, so switching between fit and fill needs no lookup.
    if (cached.url) return fitSquare(cached.url)
    if (Date.now() - cached.at < MISS_TTL_MS) return undefined
  }

  const found =
    directArt(game) ??
    (await steamSearchArt(game.name ?? '')) ??
    lookupLaunchBoxArt(game.name ?? '') ??
    undefined

  // Discord shows a square crop, so fit portrait art onto a square canvas.
  // If the fitting service is unreachable, the raw image is still better than
  // nothing.
  let url = found
  if (found) {
    const fitted = fitSquare(found)
    url = fitted === found || (await reachable(fitted)) ? fitted : found
  }

  // Keep the source URL so a different fit mode can reuse it.
  readCache().games[key] = { url: found ?? '', at: Date.now() }
  writeCache()
  return url
}
