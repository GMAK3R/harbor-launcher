import { randomUUID } from 'crypto'
import {
  readSites,
  writeSites,
  saveIconFromDataUrl,
  saveIconFromBuffer,
  removeIcon,
  toSite,
  type StoredSite
} from './store'
import type { Site, SiteInput } from '../shared/types'

function normalizeUrl(raw: string): string {
  let value = raw.trim()
  if (!value) throw new Error('Enter a URL.')
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error("That URL doesn't look valid.")
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.')
  }
  return parsed.toString()
}

async function fetchFavicon(url: string): Promise<string | undefined> {
  const host = new URL(url).hostname
  const candidates = [
    `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`
  ]
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) continue
      const buffer = Buffer.from(await response.arrayBuffer())
      const saved = saveIconFromBuffer(buffer)
      if (saved) return saved
    } catch {
      // Try the next provider.
    }
  }
  return undefined
}

export function listSites(): Site[] {
  return readSites().map(toSite)
}

export async function addSite(input: SiteInput): Promise<Site[]> {
  const url = normalizeUrl(input.url)
  const name = input.name.trim() || new URL(url).hostname.replace(/^www\./, '')
  let iconFile: string | undefined
  if (input.iconDataUrl) iconFile = saveIconFromDataUrl(input.iconDataUrl)
  else iconFile = await fetchFavicon(url)

  const stored: StoredSite = {
    id: randomUUID(),
    name,
    url,
    iconFile,
    routeDownloadsToFdm: input.routeDownloadsToFdm === true,
    createdAt: Date.now()
  }
  writeSites([...readSites(), stored])
  return listSites()
}

export async function updateSite(id: string, input: SiteInput): Promise<Site[]> {
  const sites = readSites()
  const site = sites.find((entry) => entry.id === id)
  if (!site) throw new Error('Site not found.')

  const url = normalizeUrl(input.url)
  site.name = input.name.trim() || new URL(url).hostname.replace(/^www\./, '')
  site.url = url
  if (typeof input.routeDownloadsToFdm === 'boolean') {
    site.routeDownloadsToFdm = input.routeDownloadsToFdm
  }

  if (input.iconDataUrl === null) {
    removeIcon(site.iconFile)
    site.iconFile = undefined
  } else if (typeof input.iconDataUrl === 'string') {
    site.iconFile = saveIconFromDataUrl(input.iconDataUrl, site.iconFile)
  } else if (!site.iconFile) {
    site.iconFile = await fetchFavicon(url)
  }

  writeSites(sites)
  return listSites()
}

export function removeSite(id: string): Site[] {
  const sites = readSites()
  const site = sites.find((entry) => entry.id === id)
  if (site) removeIcon(site.iconFile)
  writeSites(sites.filter((entry) => entry.id !== id))
  return listSites()
}
