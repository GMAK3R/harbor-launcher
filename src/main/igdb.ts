import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { net } from 'electron'
import { dataDir, getSettings } from './store'
import type {
  GameMeta,
  GameMetaStoreLink,
  GameMetaTrailer,
  IgdbStatus
} from '../shared/types'

/**
 * Game details from IGDB.
 *
 * Two ways in, because IGDB has no anonymous API:
 *
 *  1. **Official API** — with a Twitch application's client id and secret
 *     (`Settings → Game library`) every lookup is a single POST to
 *     `https://api.igdb.com/v4/games`. 4 requests/second, no throttling
 *     surprises, and the full record: cover, summary, genres, companies,
 *     release date, ratings, screenshots, trailers and store links.
 *  2. **Website fallback** — with no credentials, the public site is parsed
 *     instead: the search page embeds a `{"games":[…]}` payload, and each game
 *     page embeds a schema.org `VideoGame` block with the same fields. This
 *     needs no account, but IGDB's CDN puts a challenge in front of bursts of
 *     requests, so the fallback backs off for a while after a 403/429.
 *
 * Everything is cached on disk so a library of hundreds of games costs one
 * lookup per game at most.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const HEADERS = {
  'User-Agent': USER_AGENT,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
}

const SEARCH_URL = 'https://www.igdb.com/search?q='
const GAME_URL = 'https://www.igdb.com/games/'
const API_URL = 'https://api.igdb.com/v4/games'
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token'

/** Good results stay fresh for a month; misses are retried sooner. */
const HIT_TTL = 30 * 24 * 60 * 60 * 1000
const MISS_TTL = 3 * 24 * 60 * 60 * 1000
const MAX_ENTRIES = 1200
/** IGDB allows 4 requests per second; stay well under that. */
const MIN_GAP_MS = 260
/** How long the no-key website fallback stays quiet after a challenge. */
const SCRAPER_COOLDOWN = 10 * 60 * 1000

/**
 * Minecraft launchers list instances ("All the Mods 10"), not games, so they are
 * left out of IGDB lookups — matching them would only pull the wrong cover.
 */
const SKIP_STORES = /minecraft|prism|polymc|multimc|modrinth|curseforge|atlauncher|technic/i

export function isIgdbEligible(store: string | undefined): boolean {
  return !store || !SKIP_STORES.test(store)
}

export function igdbEnabled(): boolean {
  try {
    return getSettings().igdbMetadata !== false
  } catch {
    return true
  }
}

function credentials(): { clientId: string; clientSecret: string } | null {
  try {
    const settings = getSettings()
    const clientId = (settings.igdbClientId ?? '').trim()
    const clientSecret = (settings.igdbClientSecret ?? '').trim()
    return clientId && clientSecret ? { clientId, clientSecret } : null
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ parsing */

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function titleTokens(value: string): Set<string> {
  return new Set(normalizeTitle(value).split(' ').filter(Boolean))
}

/** 1 for the same title, lower for near misses, 0 when they barely overlap. */
export function titleScore(wanted: string, candidate: string): number {
  const a = normalizeTitle(wanted)
  const b = normalizeTitle(candidate)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.startsWith(`${b} `) || b.startsWith(`${a} `)) return 0.9
  if (a.includes(b) || b.includes(a)) return 0.82
  const left = titleTokens(a)
  const right = titleTokens(b)
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) if (right.has(token)) shared += 1
  const union = left.size + right.size - shared
  return (shared / union) * 0.78
}

/**
 * Library names carry decoration IGDB does not ("(2023)", "Dedicated Server").
 * The original name is always tried first; these are fallbacks.
 */
function nameVariants(name: string): string[] {
  const variants = [name]
  const trimmed = name
    .replace(/\s*\((?:[^)]*)\)\s*$/g, '')
    .replace(/\s*\[[^\]]*\]\s*$/g, '')
    .trim()
  if (trimmed && trimmed !== name) variants.push(trimmed)
  const noSuffix = name.replace(/\s+[-–—:|]\s+.*$/, '').trim()
  if (noSuffix && !variants.includes(noSuffix)) variants.push(noSuffix)
  const noEdition = name
    .replace(
      /\s*[-–—:]\s*(dedicated server|server|demo|beta|playtest|soundtrack|tool|editor)\b.*$/i,
      ''
    )
    .trim()
  if (noEdition && !variants.includes(noEdition)) variants.push(noEdition)
  const withoutThe = name.replace(/^the\s+/i, '').trim()
  if (withoutThe && !variants.includes(withoutThe)) variants.push(withoutThe)
  return variants.slice(0, 4)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim()) out.push(entry.trim())
  }
  return out
}

function asNamedList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    const name = asString((entry as { name?: unknown } | null)?.name)
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

function asImageList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    const url = asString((entry as { contentUrl?: unknown } | null)?.contentUrl)
    if (url) out.push(url)
  }
  return out
}

function isoDate(value: string | null): string | null {
  return value ? value.slice(0, 10) : null
}

function storeLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    if (/steampowered|steamcommunity/.test(host)) return 'Steam'
    if (/epicgames/.test(host)) return 'Epic'
    if (/gog\.com/.test(host)) return 'GOG'
    if (/xbox\.com|microsoft\.com/.test(host)) return 'Xbox'
    if (/playstation\.com/.test(host)) return 'PlayStation'
    if (/nintendo\.com/.test(host)) return 'Nintendo'
    if (/youtube\.com|youtu\.be/.test(host)) return 'YouTube'
    if (/twitter\.com|x\.com/.test(host)) return 'X'
    if (/igdb\.com/.test(host)) return 'IGDB'
    return host
  } catch {
    return url
  }
}

/* ------------------------------------------------------------------ network */

let lastRequestAt = 0
let queue: Promise<unknown> = Promise.resolve()

/** Serialises lookups so a library scan never floods IGDB. */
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

async function request(url: string, init?: RequestInit): Promise<Reply | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { ...HEADERS, ...(init?.headers ?? {}) } as Record<string, string>
    })
    return { status: response.status, body: await response.text() }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/* --------------------------------------------------------------- official API */

let tokenCache: { clientId: string; token: string; expiresAt: number } | null = null
let scraperBlockedUntil = 0

async function apiToken(force = false): Promise<{ clientId: string; token: string } | null> {
  const auth = credentials()
  if (!auth) return null
  if (
    !force &&
    tokenCache &&
    tokenCache.clientId === auth.clientId &&
    tokenCache.expiresAt > Date.now() + 60_000
  ) {
    return { clientId: auth.clientId, token: tokenCache.token }
  }

  const url = `${TOKEN_URL}?client_id=${encodeURIComponent(
    auth.clientId
  )}&client_secret=${encodeURIComponent(auth.clientSecret)}&grant_type=client_credentials`
  const reply = await schedule(() =>
    request(url, { method: 'POST', headers: { Accept: 'application/json' } })
  )
  if (!reply || reply.status !== 200) return null
  try {
    const data = JSON.parse(reply.body) as { access_token?: string; expires_in?: number }
    if (!data.access_token) return null
    const lifetime = (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000
    tokenCache = {
      clientId: auth.clientId,
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60_000, lifetime - 60_000)
    }
    return { clientId: auth.clientId, token: data.access_token }
  } catch {
    return null
  }
}

interface ApiImage {
  image_id?: string
}

interface ApiCompany {
  developer?: boolean
  publisher?: boolean
  company?: { name?: string }
}

interface ApiGame {
  name?: string
  summary?: string
  url?: string
  first_release_date?: number
  game_type?: number
  aggregated_rating?: number
  aggregated_rating_count?: number
  rating?: number
  rating_count?: number
  cover?: ApiImage
  screenshots?: ApiImage[]
  videos?: Array<{ video_id?: string }>
  genres?: Array<{ name?: string }>
  platforms?: Array<{ name?: string }>
  involved_companies?: ApiCompany[]
  external_games?: Array<{ url?: string }>
}

const API_FIELDS_FULL =
  'name,summary,url,first_release_date,aggregated_rating,aggregated_rating_count,rating,rating_count,cover.image_id,screenshots.image_id,videos.video_id,genres.name,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,external_games.url'

/** Narrower set used if IGDB rejects one of the richer fields. */
const API_FIELDS_SAFE =
  'name,summary,url,first_release_date,aggregated_rating,aggregated_rating_count,rating,rating_count,cover.image_id,genres.name,platforms.name,involved_companies.company.name'

function apiQuery(term: string, fields = API_FIELDS_FULL): string {
  const safe = term.replace(/["\\]/g, ' ').trim()
  return `search "${safe}"; fields ${fields}; limit 10;`
}

function apiMeta(game: ApiGame): GameMeta {
  const companies = game.involved_companies ?? []
  const developers: string[] = []
  const publishers: string[] = []
  for (const entry of companies) {
    const name = entry.company?.name?.trim()
    if (!name) continue
    if (entry.developer && !developers.includes(name)) developers.push(name)
    if (entry.publisher && !publishers.includes(name)) publishers.push(name)
  }

  const trailers: GameMetaTrailer[] = []
  for (const video of game.videos ?? []) {
    if (!video.video_id) continue
    trailers.push({
      name: 'Trailer',
      url: `https://www.youtube.com/watch?v=${video.video_id}`,
      thumbnail: `https://img.youtube.com/vi/${video.video_id}/mqdefault.jpg`
    })
  }

  const storeLinks: GameMetaStoreLink[] = []
  for (const entry of game.external_games ?? []) {
    const url = entry.url?.trim()
    if (url && /^https?:/i.test(url) && !storeLinks.some((link) => link.url === url)) {
      storeLinks.push({ label: storeLabel(url), url })
    }
  }

  const shots = (game.screenshots ?? [])
    .filter((shot) => shot.image_id)
    .map((shot) => `https://images.igdb.com/igdb/image/upload/t_1080p/${shot.image_id}.jpg`)

  const rating =
    typeof game.aggregated_rating === 'number'
      ? game.aggregated_rating
      : typeof game.rating === 'number'
        ? game.rating
        : null

  return {
    source: 'igdb',
    name: game.name ?? '',
    url: game.url ?? '',
    summary: game.summary?.trim() || null,
    genres: asNamedList(game.genres),
    platforms: asNamedList(game.platforms),
    developers: developers.slice(0, 4),
    publishers: publishers.slice(0, 4),
    releaseDate:
      typeof game.first_release_date === 'number'
        ? new Date(game.first_release_date * 1000).toISOString().slice(0, 10)
        : null,
    rating,
    ratingCount:
      typeof game.aggregated_rating_count === 'number'
        ? game.aggregated_rating_count
        : typeof game.rating_count === 'number'
          ? game.rating_count
          : null,
    coverUrl: game.cover?.image_id
      ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${game.cover.image_id}.jpg`
      : null,
    screenshots: shots.slice(0, 8),
    trailers: trailers.slice(0, 4),
    storeLinks: storeLinks.slice(0, 6),
    keywords: []
  }
}

function apiPick(wanted: string, games: ApiGame[]): ApiGame | null {
  let best: ApiGame | null = null
  let bestScore = 0
  for (const game of games) {
    if (!game.name) continue
    let score = titleScore(wanted, game.name)
    if (score === 0) continue
    // Prefer the plain game over a DLC or a spin-off with the same title.
    if (!/\b(dlc|expansion|pack|bonus|soundtrack)\b/i.test(game.name)) score += 0.05
    if (score > bestScore) {
      bestScore = score
      best = game
    }
  }
  return bestScore >= 0.6 ? best : null
}

interface LookupResult {
  meta: GameMeta | null
  /** False when IGDB could not be asked at all (blocked, offline, bad keys). */
  asked: boolean
}

let apiFullFieldsBroken = false

async function apiFetch(
  variant: string,
  forceToken = false
): Promise<{ status: number; games: ApiGame[] } | null> {
  const auth = await apiToken(forceToken)
  if (!auth) return null
  const fields = apiFullFieldsBroken ? API_FIELDS_SAFE : API_FIELDS_FULL
  const reply = await schedule(() =>
    request(API_URL, {
      method: 'POST',
      headers: {
        'Client-ID': auth.clientId,
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'text/plain',
        Accept: 'application/json'
      },
      body: apiQuery(variant, fields)
    })
  )
  if (!reply) return null
  return { status: reply.status, games: reply.status === 200 ? parseApiBody(reply.body) : [] }
}

async function apiLookup(name: string, force = false): Promise<LookupResult> {
  let answered = false

  for (const variant of nameVariants(name)) {
    let reply = await apiFetch(variant, force)
    if (!reply) return { meta: null, asked: answered }

    if (reply.status === 401) {
      // Token revoked or expired early: refresh once and retry this variant.
      tokenCache = null
      reply = await apiFetch(variant, true)
      if (!reply) return { meta: null, asked: answered }
    }

    if (reply.status === 400 && !apiFullFieldsBroken) {
      // One of the optional fields is not accepted: carry on with the core set.
      apiFullFieldsBroken = true
      reply = await apiFetch(variant, force)
      if (!reply) return { meta: null, asked: answered }
    }

    if (reply.status === 429) {
      // Over the 4/s budget: stop for this game rather than hammering.
      await new Promise((resolve) => setTimeout(resolve, 900))
      return { meta: null, asked: answered }
    }

    if (reply.status !== 200) continue
    answered = true
    const picked = apiPick(name, reply.games) ?? apiPick(variant, reply.games)
    if (picked) return { meta: apiMeta(picked), asked: true }
  }

  return { meta: null, asked: answered }
}

function parseApiBody(body: string): ApiGame[] {
  try {
    const parsed = JSON.parse(body) as unknown
    return Array.isArray(parsed) ? (parsed as ApiGame[]) : []
  } catch {
    return []
  }
}

/* ------------------------------------------------------------- website parse */

/** Reads a balanced JSON object starting at `start`. */
function readJsonObject(text: string, start: number): string | null {
  if (text[start] !== '{') return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return null
}

interface SearchHit {
  name: string
  slug: string
  cover: string | null
  releaseDate: string | null
  category: string | null
  platforms: string[]
}

interface RawSearchHit {
  name?: unknown
  slug?: unknown
  cloudinary_cover?: unknown
  release_date?: unknown
  category?: { name?: unknown } | null
  simple_platforms?: unknown
}

function parseSearch(html: string): SearchHit[] {
  const anchor = html.indexOf('{"games":[')
  if (anchor === -1) return []
  const raw = readJsonObject(html, anchor)
  if (!raw) return []
  let parsed: { games?: RawSearchHit[] }
  try {
    parsed = JSON.parse(raw) as { games?: RawSearchHit[] }
  } catch {
    return []
  }
  const hits: SearchHit[] = []
  for (const entry of parsed.games ?? []) {
    const name = typeof entry.name === 'string' ? entry.name : null
    const slug = typeof entry.slug === 'string' ? entry.slug : null
    if (!name || !slug) continue
    const platforms: string[] = []
    if (Array.isArray(entry.simple_platforms)) {
      for (const platform of entry.simple_platforms) {
        if (Array.isArray(platform) && typeof platform[0] === 'string') platforms.push(platform[0])
      }
    }
    hits.push({
      name,
      slug,
      cover:
        typeof entry.cloudinary_cover === 'string' && entry.cloudinary_cover
          ? entry.cloudinary_cover
          : null,
      releaseDate: typeof entry.release_date === 'string' ? entry.release_date : null,
      category:
        entry.category && typeof entry.category.name === 'string' ? entry.category.name : null,
      platforms
    })
  }
  return hits
}

function parseGamePage(html: string, slug: string): GameMeta | null {
  const blocks = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
  for (const block of blocks) {
    let data: Record<string, unknown>
    try {
      data = JSON.parse(block[1]) as Record<string, unknown>
    } catch {
      continue
    }
    if (data['@type'] !== 'VideoGame') continue

    const name = asString(data.name) ?? slug
    const image = asString((data.image as { contentUrl?: unknown } | undefined)?.contentUrl)
    const ogImage = /property="og:image"\s+content="([^"]+)"/i.exec(html)?.[1] ?? null
    const cover =
      ogImage ??
      (image ? image.replace('/t_1080p/', '/t_cover_big_2x/').replace(/\.webp$/, '.jpg') : null)

    const rating = data.aggregateRating as
      | { ratingValue?: unknown; ratingCount?: unknown }
      | undefined

    const trailers: GameMetaTrailer[] = []
    if (Array.isArray(data.trailer)) {
      for (const entry of data.trailer) {
        const embed = asString((entry as { embedUrl?: unknown }).embedUrl)
        if (!embed) continue
        const id = /embed\/([\w-]+)/.exec(embed)?.[1]
        trailers.push({
          name: asString((entry as { name?: unknown }).name) ?? 'Trailer',
          url: id ? `https://www.youtube.com/watch?v=${id}` : embed,
          thumbnail: asString((entry as { thumbnailUrl?: unknown }).thumbnailUrl)
        })
      }
    }

    const storeLinks: GameMetaStoreLink[] = []
    for (const url of asStringList(data.sameAs)) {
      if (!/^https?:/i.test(url)) continue
      storeLinks.push({ label: storeLabel(url), url })
    }

    return {
      source: 'igdb',
      name,
      url: asString(data.url) ?? `${GAME_URL}${slug}`,
      summary: asString(data.abstract),
      genres: asStringList(data.genre),
      platforms: asNamedList(data.gamePlatform),
      developers: asNamedList(data.author),
      publishers: asNamedList(data.publisher),
      releaseDate: isoDate(asString(data.datePublished)),
      rating: typeof rating?.ratingValue === 'number' ? rating.ratingValue : null,
      ratingCount: typeof rating?.ratingCount === 'number' ? rating.ratingCount : null,
      coverUrl: cover,
      screenshots: asImageList(data.screenshot).slice(0, 8),
      trailers: trailers.slice(0, 4),
      storeLinks: storeLinks.slice(0, 6),
      keywords: asStringList(data.keywords).slice(0, 12)
    }
  }
  return null
}

async function scrape(url: string): Promise<{ body: string | null; asked: boolean }> {
  if (Date.now() < scraperBlockedUntil) return { body: null, asked: false }
  const reply = await schedule(() => request(url))
  if (!reply) return { body: null, asked: false }
  if (reply.status === 403 || reply.status === 429) {
    // Cloudflare is challenging this client; stop knocking for a while.
    scraperBlockedUntil = Date.now() + SCRAPER_COOLDOWN
    return { body: null, asked: false }
  }
  if (reply.status !== 200) return { body: null, asked: true }
  return { body: reply.body, asked: true }
}

async function scrapeLookup(name: string): Promise<LookupResult> {
  let asked = false
  for (const variant of nameVariants(name)) {
    const search = await scrape(`${SEARCH_URL}${encodeURIComponent(variant)}`)
    if (search.asked) asked = true
    const html = search.body
    if (!html) continue
    const hits = parseSearch(html)
    if (hits.length === 0) continue

    let best: SearchHit | null = null
    let bestScore = 0
    for (const hit of hits) {
      let score = Math.max(titleScore(name, hit.name), titleScore(variant, hit.name))
      if (score === 0) continue
      if (hit.category && hit.category.toLowerCase().includes('main game')) score += 0.05
      if (hit.platforms.some((platform) => /windows|pc/i.test(platform))) score += 0.03
      if (score > bestScore) {
        bestScore = score
        best = hit
      }
    }
    if (!best || bestScore < 0.62) continue

    const page = await scrape(`${GAME_URL}${best.slug}`)
    if (page.asked) asked = true
    const meta = page.body ? parseGamePage(page.body, best.slug) : null
    if (meta) {
      if (!meta.coverUrl && best.cover) {
        meta.coverUrl = `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${best.cover}.jpg`
      }
      if (!meta.releaseDate && best.releaseDate) meta.releaseDate = best.releaseDate.slice(0, 10)
      return { meta, asked: true }
    }
  }
  return { meta: null, asked }
}

/* -------------------------------------------------------------------- cache */

interface CacheEntry {
  at: number
  meta: GameMeta | null
}

interface CacheFile {
  version: 1
  entries: Record<string, CacheEntry>
}

function cachePath(): string {
  const dir = dataDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'igdb-cache.json')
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
      .forEach((key) => delete cache.entries[key])
  }
  try {
    writeFileSync(cachePath(), JSON.stringify(cache), 'utf8')
  } catch {
    // A cache write failure should never break a lookup.
  }
}

export function clearIgdbCache(): void {
  writeCache({ version: 1, entries: {} })
}

/* ------------------------------------------------------------------ lookups */

/**
 * Everything IGDB knows about a game: cover, summary, genres, companies, release
 * date, rating, screenshots and trailers. Cached on disk between launches.
 */
export async function lookupIgdb(
  name: string,
  options: { force?: boolean } = {}
): Promise<GameMeta | null> {
  const title = name.trim()
  if (!title || !igdbEnabled()) return null

  const key = normalizeTitle(title)
  if (!key) return null

  if (!options.force) {
    const cached = readCache().entries[key]
    if (cached) {
      const ttl = cached.meta ? HIT_TTL : MISS_TTL
      if (Date.now() - cached.at < ttl) return cached.meta
    }
  }

  let result: LookupResult = { meta: null, asked: false }
  if (credentials()) {
    result = await apiLookup(title, options.force)
    if (!result.meta && !result.asked) result = await scrapeLookup(title)
  } else {
    result = await scrapeLookup(title)
  }

  // Only remember a miss when IGDB actually answered — a block, a rate limit or
  // an offline moment should be retried instead of suppressed for days.
  if (result.meta || result.asked) {
    const cache = readCache()
    cache.entries[key] = { at: Date.now(), meta: result.meta }
    writeCache(cache)
  }
  return result.meta
}

/** Just the portrait box art, for the Library's cover fallbacks. */
export async function igdbCoverUrl(name: string): Promise<string | null> {
  const meta = await lookupIgdb(name)
  return meta?.coverUrl ?? null
}

/** Settings uses this to tell the user whether their Twitch keys work. */
export async function testIgdbCredentials(): Promise<IgdbStatus> {
  const auth = credentials()
  const cached = Object.keys(readCache().entries).length
  if (!auth) {
    return { configured: false, connected: false, cached, error: null }
  }

  const reply = await schedule(() =>
    request(TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
        grant_type: 'client_credentials'
      }).toString()
    })
  )
  if (!reply) {
    return { configured: true, connected: false, cached, error: 'Could not reach Twitch.' }
  }
  if (reply.status !== 200) {
    return {
      configured: true,
      connected: false,
      cached,
      error:
        reply.status === 400 || reply.status === 401
          ? 'Twitch rejected these credentials.'
          : `Twitch answered ${reply.status}.`
    }
  }
  try {
    const data = JSON.parse(reply.body) as { access_token?: string; expires_in?: number }
    if (!data.access_token) throw new Error('no token')
    tokenCache = {
      clientId: auth.clientId,
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60_000, (data.expires_in ?? 3600) * 1000 - 60_000)
    }
  } catch {
    return { configured: true, connected: false, cached, error: 'Twitch sent an odd response.' }
  }
  return { configured: true, connected: true, cached, error: null }
}
