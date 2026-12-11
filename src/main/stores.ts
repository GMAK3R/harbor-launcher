import type { SteamSearchResult } from '../shared/types'

export interface StoreMetadata {
  name: string
  store: string
  storeUrl: string
  description?: string
  /** e.g. "Overwhelmingly Positive · 96% of 67,027" */
  review?: string
  coverBuffer?: Buffer
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim()
}

function stripHtml(value: string): string {
  let text = value.replace(/<[^>]*>/g, ' ')
  text = decodeEntities(text)
  text = decodeEntities(text)
  return text.replace(/\s+/g, ' ').trim()
}

function cleanTitle(raw: string): string {
  let value = stripHtml(raw)
  value = value.replace(/\s*[|·-]\s*(?:GOG\.COM|Epic Games Store|itch\.io|Steam)\s*$/i, '')
  value = value.replace(/\s+\d+%\s+off\s*$/i, '')
  value = value.replace(/\s+on Steam\s*$/i, '')
  return value.trim()
}

function metaContent(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const attribute = `(?:property|name)=["']${escaped}["']`
  const patterns = [
    new RegExp(`<meta[^>]*${attribute}[^>]*content="([^"]*)"`, 'i'),
    new RegExp(`<meta[^>]*content="([^"]*)"[^>]*${attribute}`, 'i'),
    new RegExp(`<meta[^>]*${attribute}[^>]*content='([^']*)'`, 'i'),
    new RegExp(`<meta[^>]*content='([^']*)'[^>]*${attribute}`, 'i')
  ]
  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1]) return decodeEntities(match[1])
  }
  return undefined
}

interface ProductJsonLd {
  name?: string
  description?: string
  image?: string
  type?: string
}

function findProductJsonLd(html: string): ProductJsonLd {
  const scripts = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )
  for (const script of scripts) {
    try {
      const parsed = JSON.parse(script[1]) as Record<string, unknown>
      const roots = Array.isArray(parsed) ? parsed : [parsed]
      for (const root of roots) {
        const record = root as Record<string, unknown>
        const candidates = Array.isArray(record['@graph']) ? (record['@graph'] as unknown[]) : [record]
        for (const candidate of candidates) {
          const item = candidate as Record<string, unknown>
          const types = Array.isArray(item['@type']) ? (item['@type'] as string[]) : [item['@type'] as string]
          if (!types.includes('Product') && !types.includes('VideoGame')) continue

          const image = Array.isArray(item.image) ? (item.image[0] as string) : (item.image as string)
          return {
            name: typeof item.name === 'string' ? item.name : undefined,
            description: typeof item.description === 'string' ? item.description : undefined,
            image: typeof image === 'string' ? image : undefined,
            type: types.join(',')
          }
        }
      }
    } catch {
      // Ignore malformed structured data.
    }
  }
  return {}
}

interface PageMeta {
  name?: string
  description?: string
  imageUrl?: string
}

function extractPageMeta(html: string, baseUrl: URL): PageMeta {
  const jsonLd = findProductJsonLd(html)
  const h1 =
    html.match(/<h1[^>]*class=["'][^"']*game_title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
    html.match(/<h1[^>]*itemprop=["']name["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1]
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const rawName =
    jsonLd.name ??
    (h1 ? stripHtml(h1) : undefined) ??
    metaContent(html, 'og:title') ??
    metaContent(html, 'twitter:title') ??
    (titleTag ? stripHtml(titleTag) : undefined)

  const rawDescription =
    jsonLd.description ??
    metaContent(html, 'og:description') ??
    metaContent(html, 'description')

  const rawImage =
    jsonLd.image ?? metaContent(html, 'og:image') ?? metaContent(html, 'twitter:image')

  let imageUrl: string | undefined
  if (rawImage) {
    try {
      imageUrl = new URL(rawImage, baseUrl).toString()
    } catch {
      imageUrl = undefined
    }
  }

  return {
    name: rawName ? cleanTitle(rawName) : undefined,
    description: rawDescription ? stripHtml(rawDescription).slice(0, 500) : undefined,
    imageUrl
  }
}

async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      lastError = error
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 600))
      }
    }
  }
  throw lastError
}

async function fetchText(url: string): Promise<string> {
  return withRetry(async () => {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml'
      },
      signal: AbortSignal.timeout(20000),
      redirect: 'follow'
    })
    if (!response.ok) throw new Error(`Could not load the store page (HTTP ${response.status}).`)
    return await response.text()
  })
}

async function fetchJson<T>(url: string): Promise<T> {
  return withRetry(async () => {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) throw new Error(`Store request failed (HTTP ${response.status}).`)
    return (await response.json()) as T
  })
}

async function fetchImage(url: string): Promise<Buffer | undefined> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(20000),
      redirect: 'follow'
    })
    if (!response.ok) return undefined
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength === 0 || buffer.byteLength > 12 * 1024 * 1024) return undefined
    return Buffer.from(buffer)
  } catch {
    return undefined
  }
}

function parseSteamReview(html: string): string | undefined {
  const marker = html.indexOf('id="appReviewsAll_responsive"')
  if (marker === -1) return undefined
  const slice = html.slice(marker, marker + 2500)
  const label = slice.match(/class="game_review_summary[^"]*"[^>]*>([^<]+)</)?.[1]?.trim()
  if (!label) return undefined
  const stats = slice.match(/\((\d+)% of ([\d,]+)\)/)
  return stats ? `${decodeEntities(label)} · ${stats[1]}% of ${stats[2]}` : decodeEntities(label)
}

interface SteamAppDetails {
  name?: string
  short_description?: string
  header_image?: string
}

async function fetchSteam(appId: string, storeUrl: string): Promise<StoreMetadata> {
  const pageHtml = await fetchText(storeUrl).catch(() => '')
  const review = pageHtml ? parseSteamReview(pageHtml) : undefined
  const pageMeta = pageHtml ? extractPageMeta(pageHtml, new URL(storeUrl)) : {}

  let name = pageMeta.name
  let description = pageMeta.description
  let coverBuffer: Buffer | undefined

  try {
    const payload = await fetchJson<Record<string, { success?: boolean; data?: SteamAppDetails }>>(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=us&l=english`
    )
    const entry = payload[appId]
    if (entry?.success && entry.data) {
      name = entry.data.name?.trim() || name
      description = entry.data.short_description?.trim() || description
      const candidates = [
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`,
        `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
        entry.data.header_image
      ]
      for (const candidate of candidates) {
        if (!candidate) continue
        coverBuffer = await fetchImage(candidate)
        if (coverBuffer) break
      }
    }
  } catch {
    // Fall back to the store page metadata below.
  }

  if (!coverBuffer && pageMeta.imageUrl) {
    coverBuffer = await fetchImage(pageMeta.imageUrl)
  }
  if (!coverBuffer && pageHtml) {
    const header = pageHtml.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i)?.[1]
    if (header) coverBuffer = await fetchImage(header)
  }

  return {
    name: name || `Steam App ${appId}`,
    store: 'Steam',
    storeUrl,
    description,
    review,
    coverBuffer
  }
}

async function fetchOfficialPage(url: URL, store: string): Promise<StoreMetadata> {
  const html = await fetchText(url.toString())
  const meta = extractPageMeta(html, url)
  if (!meta.name) throw new Error('Could not read game details from that store page.')
  const coverBuffer = meta.imageUrl ? await fetchImage(meta.imageUrl) : undefined
  return {
    name: meta.name,
    store,
    storeUrl: url.toString(),
    description: meta.description,
    coverBuffer
  }
}

export async function searchSteam(term: string): Promise<SteamSearchResult[]> {
  const query = term.trim()
  if (!query) return []
  const payload = await fetchJson<{
    items?: Array<{ type?: string; id?: number; name?: string; tiny_image?: string }>
  }>(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=english&cc=US`
  )
  return (payload.items ?? [])
    .filter((item) => item.type === 'app' && typeof item.id === 'number' && item.name)
    .slice(0, 6)
    .map((item) => ({
      appId: String(item.id),
      name: String(item.name),
      image: typeof item.tiny_image === 'string' ? item.tiny_image : undefined
    }))
}

export async function fetchStoreMetadata(rawUrl: string): Promise<StoreMetadata> {
  let value = rawUrl.trim()
  if (!value) throw new Error('Paste a store link first.')
  if (/^\d+$/.test(value)) value = `https://store.steampowered.com/app/${value}/`
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("That doesn't look like a valid link.")
  }

  const host = url.hostname.toLowerCase()

  if (host === 'store.steampowered.com' || host === 'steampowered.com') {
    const appId = url.pathname.match(/\/app\/(\d+)/i)?.[1]
    if (!appId) {
      throw new Error('That Steam link has no app ID — use a store.steampowered.com/app/… page.')
    }
    return fetchSteam(appId, url.toString())
  }
  if (host === 'itch.io' || host.endsWith('.itch.io')) {
    return fetchOfficialPage(url, 'itch.io')
  }
  if (host === 'gog.com' || host.endsWith('.gog.com')) {
    return fetchOfficialPage(url, 'GOG')
  }
  if (host === 'store.epicgames.com') {
    return fetchOfficialPage(url, 'Epic')
  }

  throw new Error(
    'Harbor only accepts official store links from Steam, itch.io, GOG, or the Epic Games Store.'
  )
}
