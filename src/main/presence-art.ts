import { nativeImage, net } from 'electron'
import fs from 'fs'
import { join } from 'path'
import {
  customArtUrl,
  fitSquare,
  rememberAspect,
  steamCapsule,
  steamHeader
} from './art-url'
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
  /** Resolved source image URL, or empty when nothing matched. */
  url: string
  /** Pixel size, so auto-fitting needs no re-download. */
  width?: number
  height?: number
  /** Edge colour of the cover, used as padding on the card. */
  bg?: string
  at: number
}

/** Bumped when the cache shape changes, so old entries are re-resolved. */
const CACHE_VERSION = 8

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


/** Image dimensions from the file header (PNG, JPEG, WebP). */
function dimensionsOf(buffer: Buffer): { width: number; height: number } | undefined {
  // PNG: IHDR holds width and height as big-endian 32-bit values.
  if (
    buffer.length > 24 &&
    buffer.readUInt32BE(0) === 0x89504e47 &&
    buffer.toString('ascii', 12, 16) === 'IHDR'
  ) {
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    return width > 0 && height > 0 ? { width, height } : undefined
  }
  // WebP: VP8X stores 24-bit (width-1) and (height-1).
  if (
    buffer.length > 30 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP' &&
    buffer.toString('ascii', 12, 16) === 'VP8X'
  ) {
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16))
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16))
    return width > 0 && height > 0 ? { width, height } : undefined
  }
  // JPEG: walk the markers to the first start-of-frame segment.
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1
        continue
      }
      const marker = buffer[offset + 1]
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2
        continue
      }
      const length = buffer.readUInt16BE(offset + 2)
      if (length < 2) break
      if (marker >= 0xc0 && marker <= 0xc3) {
        const height = buffer.readUInt16BE(offset + 5)
        const width = buffer.readUInt16BE(offset + 7)
        return width > 0 && height > 0 ? { width, height } : undefined
      }
      offset += 2 + length
    }
  }
  return undefined
}

const MAX_ART_BYTES = 8 * 1024 * 1024
interface ArtSize {
  width: number
  height: number
  /** Average colour of the cover's left and right edges, as hex without `#`. */
  bg?: string
}

/**
 * Samples the cover's side edges. Padding the square with that colour makes
 * the letterboxing disappear, so the whole box art reads as the card.
 */
function edgeColour(buffer: Buffer): string | undefined {
  try {
    const image = nativeImage.createFromBuffer(buffer)
    const { width, height } = image.getSize()
    if (!width || !height) return undefined
    const bitmap = image.toBitmap()
    if (bitmap.length < width * height * 4) return undefined

    let red = 0
    let green = 0
    let blue = 0
    let count = 0
    for (const x of [Math.floor(width * 0.01), Math.floor(width * 0.99)]) {
      for (let step = 0; step < 24; step += 1) {
        const y = Math.floor(((step + 0.5) * height) / 24)
        const offset = (y * width + Math.min(x, width - 1)) * 4
        blue += bitmap[offset]
        green += bitmap[offset + 1]
        red += bitmap[offset + 2]
        count += 1
      }
    }
    if (!count) return undefined
    const hex = (value: number): string =>
      Math.max(0, Math.min(255, Math.round(value / count)))
        .toString(16)
        .padStart(2, '0')
    return `${hex(red)}${hex(green)}${hex(blue)}`
  } catch {
    return undefined
  }
}

/** Downloads a cover once to learn its shape, which drives auto-fitting. */
async function measureSize(url: string): Promise<ArtSize | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(url, { signal: controller.signal })
    if (!response.ok) return undefined
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length === 0 || buffer.length > MAX_ART_BYTES) return undefined
    const size = dimensionsOf(buffer)
    if (!size) return undefined
    return { ...size, bg: edgeColour(buffer) }
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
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
  // A custom image or GIF replaces the automatic cover for games set to use it.
  const custom = customArtUrl()
  if (custom && game.discordArt === 'custom') return custom

  const key = playtimeKey(game)
  const cached = readCache().games[key]
  if (cached) {
    // Raw URLs are cached, so switching modes needs no lookup or download.
    if (cached.url) {
      if (cached.width && cached.height) {
        rememberAspect(cached.url, cached.width, cached.height, cached.bg)
      }
      return fitSquare(cached.url)
    }
    if (Date.now() - cached.at < MISS_TTL_MS) return undefined
  }

  const found =
    directArt(game) ??
    (await steamSearchArt(game.name ?? '')) ??
    lookupLaunchBoxArt(game.name ?? '') ??
    undefined

  // Measure the cover once: auto-fitting uses its shape to decide whether to
  // pad it, crop it, or leave it alone. The raw image is still better than
  // nothing if the fitting service can't be reached.
  let size: ArtSize | undefined
  let url = found
  if (found) {
    size = await measureSize(found)
    if (size) rememberAspect(found, size.width, size.height, size.bg)
    const fitted = fitSquare(found)
    url = fitted === found || (await reachable(fitted)) ? fitted : found
  }

  readCache().games[key] = {
    url: found ?? '',
    width: size?.width,
    height: size?.height,
    bg: size?.bg,
    at: Date.now()
  }
  writeCache()
  return url
}
