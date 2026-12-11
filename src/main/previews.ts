import { net } from 'electron'
import type { GamePreview } from '../shared/types'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const CACHE_MS = 60 * 60 * 1000

const cache = new Map<string, { at: number; preview: GamePreview }>()

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, ...(init?.headers ?? {}) }
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Store screenshots + short description for a Steam app. */
export async function fetchSteamPreview(appId: string): Promise<GamePreview> {
  const key = `steam:${appId}`
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.preview

  let preview: GamePreview = { description: null, images: [] }
  const payload = (await fetchJson(
    `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&filters=basic,screenshots`
  )) as
    | Record<
        string,
        {
          success?: boolean
          data?: {
            short_description?: string
            header_image?: string
            screenshots?: Array<{ path_thumbnail?: string; path_full?: string }>
          }
        }
      >
    | null

  const data = payload?.[appId]?.data
  if (data) {
    const images = (data.screenshots ?? [])
      .map((shot) => shot.path_full || shot.path_thumbnail)
      .filter((url): url is string => Boolean(url))
    preview = {
      description: data.short_description ?? null,
      images: images.length > 0 ? images.slice(0, 6) : data.header_image ? [data.header_image] : []
    }
  }

  cache.set(key, { at: Date.now(), preview })
  return preview
}

interface EpicElement {
  title?: string
  description?: string
  keyImages?: Array<{ type?: string; url?: string }>
}

/** Store media + short description for an Epic title, via the public catalog. */
export async function fetchEpicPreview(title: string): Promise<GamePreview> {
  const key = `epic:${normalizeTitle(title)}`
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.preview

  let preview: GamePreview = { description: null, images: [] }
  const payload = (await fetchJson('https://store.epicgames.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query HarborGamePreview($keywords: String!, $country: String!, $locale: String!) {
        Catalog {
          searchStore(keywords: $keywords, country: $country, locale: $locale) {
            elements { title description keyImages { type url } }
          }
        }
      }`,
      variables: { keywords: title, country: 'US', locale: 'en-US' }
    })
  })) as
    | { data?: { Catalog?: { searchStore?: { elements?: EpicElement[] } } } }
    | null

  const elements = payload?.data?.Catalog?.searchStore?.elements ?? []
  if (elements.length > 0) {
    const wanted = normalizeTitle(title)
    const element =
      elements.find((entry) => normalizeTitle(entry.title ?? '') === wanted) ?? elements[0]
    const images: string[] = []
    const push = (url?: string): void => {
      if (!url || !/^https?:/i.test(url) || images.includes(url)) return
      images.push(url)
    }
    const byType = (type: string): string[] =>
      (element.keyImages ?? [])
        .filter((image) => image.type === type)
        .map((image) => image.url ?? '')

    // featuredMedia are the store's screenshots; wide/tall art are fallbacks.
    for (const url of byType('featuredMedia')) push(url)
    for (const url of byType('OfferImageWide')) push(url)
    for (const url of byType('DieselStoreFrontWide')) push(url)
    for (const url of byType('OfferImageTall')) push(url)
    for (const url of byType('Thumbnail')) push(url)

    preview = {
      description: element.description?.trim() || null,
      images: images.slice(0, 6)
    }
  }

  cache.set(key, { at: Date.now(), preview })
  return preview
}
