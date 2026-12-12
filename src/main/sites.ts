import { randomUUID } from 'crypto'
import { nativeImage, type NativeImage } from 'electron'
import {
  readFolders,
  readSites,
  writeFolders,
  writeSites,
  saveIconFromDataUrl,
  saveIconFromBuffer,
  removeIcon,
  toSite,
  type StoredFolder,
  type StoredSite
} from './store'
import type { FolderSnapshot, Site, SiteFolder, SiteInput } from '../shared/types'

const ICON_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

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

interface IconCandidate {
  url: string
  score: number
}

function parseSizeList(value?: string | null): number {
  if (!value) return 0
  let best = 0
  for (const match of value.matchAll(/(\d+)x(\d+)/gi)) {
    best = Math.max(best, Math.min(Number(match[1]), Number(match[2])))
  }
  return best
}

function absoluteUrl(base: string, href: string): string | null {
  try {
    return new URL(href, base).toString()
  } catch {
    return null
  }
}

async function fetchText(url: string, timeout: number): Promise<string | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': ICON_USER_AGENT }
    })
    if (!response.ok) return null
    return (await response.text()).slice(0, 800_000)
  } catch {
    return null
  }
}

async function downloadIcon(url: string, timeout: number): Promise<Buffer | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': ICON_USER_AGENT }
    })
    if (!response.ok) return null
    const buffer = Buffer.from(await response.arrayBuffer())
    return buffer.length > 64 && buffer.length < 5_000_000 ? buffer : null
  } catch {
    return null
  }
}

/**
 * Finds the biggest icon a site actually publishes: web app manifest icons
 * (often 512 px), apple-touch-icon, then sized <link rel="icon"> entries.
 * Favicon services are only used when the site exposes nothing bigger.
 */
async function collectIconCandidates(pageUrl: string): Promise<IconCandidate[]> {
  const candidates: IconCandidate[] = []
  const page = await fetchText(pageUrl, 6000)

  if (page) {
    for (const tag of page.match(/<link\b[^>]*>/gi) ?? []) {
      const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? ''
      const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
      if (!href) continue

      if (rel.includes('manifest')) {
        const manifestUrl = absoluteUrl(pageUrl, href)
        if (!manifestUrl) continue
        const manifest = await fetchText(manifestUrl, 6000)
        if (!manifest) continue
        try {
          const data = JSON.parse(manifest) as {
            icons?: Array<{ src?: string; sizes?: string }>
          }
          for (const icon of data.icons ?? []) {
            if (!icon.src) continue
            const url = absoluteUrl(manifestUrl, icon.src)
            if (url) candidates.push({ url, score: parseSizeList(icon.sizes) || 64 })
          }
        } catch {
          // Ignore a malformed manifest; the link tags below still work.
        }
        continue
      }

      if (!rel.includes('icon')) continue
      const url = absoluteUrl(pageUrl, href)
      if (!url) continue
      let score = parseSizeList(/sizes\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1])
      if (!score) {
        score = rel.includes('apple-touch-icon') ? 180 : rel.includes('mask-icon') ? 64 : 32
      }
      candidates.push({ url, score })
    }
  }

  const origin = new URL(pageUrl).origin
  candidates.push({ url: `${origin}/apple-touch-icon.png`, score: 180 })
  candidates.push({ url: `${origin}/apple-touch-icon-precomposed.png`, score: 180 })
  candidates.push({ url: `${origin}/favicon.ico`, score: 32 })

  const host = new URL(pageUrl).hostname
  candidates.push({
    url: `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}`,
    score: 24
  })
  candidates.push({
    url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
    score: 16
  })

  const seen = new Set<string>()
  return candidates
    .sort((a, b) => b.score - a.score)
    .filter((candidate) => {
      if (seen.has(candidate.url)) return false
      seen.add(candidate.url)
      return true
    })
}

async function pickBestIcon(candidates: IconCandidate[]): Promise<NativeImage | null> {
  const deadline = Date.now() + 15_000
  let best: { image: NativeImage; size: number } | null = null
  let attempts = 0

  for (const candidate of candidates) {
    if (attempts >= 6 || Date.now() > deadline) break
    const buffer = await downloadIcon(candidate.url, 6000)
    if (!buffer) continue
    attempts += 1
    const image = nativeImage.createFromBuffer(buffer)
    if (image.isEmpty()) continue
    const { width, height } = image.getSize()
    const size = Math.min(width, height)
    if (!best || size > best.size) best = { image, size }
    // 192 px already covers the largest tile size comfortably.
    if (size >= 192) break
  }
  return best?.image ?? null
}

/**
 * Cuts away uniform or transparent margins so a padded logo fills its round
 * tile (Vimm's icon, for example, is a circle on a white square).
 */
function trimIcon(image: NativeImage): NativeImage {
  try {
    const { width, height } = image.getSize()
    if (width < 8 || height < 8) return image
    const bitmap = image.toBitmap()
    const pixel = (x: number, y: number): { r: number; g: number; b: number; a: number } => {
      const index = (y * width + x) * 4
      return {
        b: bitmap[index],
        g: bitmap[index + 1],
        r: bitmap[index + 2],
        a: bitmap[index + 3]
      }
    }

    const corners = [
      pixel(0, 0),
      pixel(width - 1, 0),
      pixel(0, height - 1),
      pixel(width - 1, height - 1)
    ]
    const transparent = corners.every((corner) => corner.a < 16)
    const base = corners[0]
    const solid = corners.every(
      (corner) =>
        Math.abs(corner.r - base.r) +
          Math.abs(corner.g - base.g) +
          Math.abs(corner.b - base.b) <
          24 && Math.abs(corner.a - base.a) < 16
    )
    if (!transparent && !solid) return image

    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const color = pixel(x, y)
        const content = transparent
          ? color.a > 16
          : Math.abs(color.r - base.r) +
                Math.abs(color.g - base.g) +
                Math.abs(color.b - base.b) >
              28
        if (!content) continue
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    if (maxX < minX || maxY < minY) return image

    const cropWidth = maxX - minX + 1
    const cropHeight = maxY - minY + 1
    const coverage = (cropWidth * cropHeight) / (width * height)
    if (cropWidth < 8 || cropHeight < 8 || coverage < 0.05 || coverage > 0.98) return image

    const cropped = image.crop({ x: minX, y: minY, width: cropWidth, height: cropHeight })
    return cropped.isEmpty() ? image : cropped
  } catch {
    return image
  }
}

async function fetchSiteIcon(url: string): Promise<string | undefined> {
  const candidates = await collectIconCandidates(url)
  const image = await pickBestIcon(candidates)
  if (!image) return undefined
  return saveIconFromBuffer(trimIcon(image).toPNG())
}

export function listSites(): Site[] {
  return readSites().map(toSite)
}

export async function addSite(input: SiteInput): Promise<Site[]> {
  const url = normalizeUrl(input.url)
  const name = input.name.trim() || new URL(url).hostname.replace(/^www\./, '')
  let iconFile: string | undefined
  if (input.iconDataUrl) iconFile = saveIconFromDataUrl(input.iconDataUrl)
  else iconFile = await fetchSiteIcon(url)

  const stored: StoredSite = {
    id: randomUUID(),
    name,
    url,
    iconFile,
    iconSource: input.iconDataUrl ? 'custom' : 'auto',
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
    site.iconSource = undefined
  } else if (typeof input.iconDataUrl === 'string') {
    site.iconFile = saveIconFromDataUrl(input.iconDataUrl, site.iconFile)
    site.iconSource = 'custom'
  } else if (!site.iconFile) {
    site.iconFile = await fetchSiteIcon(url)
    site.iconSource = 'auto'
  }

  writeSites(sites)
  return listSites()
}

/** Re-fetches one site's icon using the site's own large artwork. */
export async function refreshSiteIcon(id: string): Promise<Site[]> {
  const sites = readSites()
  const site = sites.find((entry) => entry.id === id)
  if (!site) throw new Error('Site not found.')
  const iconFile = await fetchSiteIcon(site.url)
  if (iconFile) {
    removeIcon(site.iconFile)
    site.iconFile = iconFile
    site.iconSource = 'auto'
    writeSites(sites)
  }
  return listSites()
}

/** Re-fetches every automatically fetched icon (custom uploads are kept). */
export async function refreshAllSiteIcons(): Promise<Site[]> {
  const sites = readSites()
  let changed = false
  for (const site of sites) {
    if (site.iconSource === 'custom') continue
    const iconFile = await fetchSiteIcon(site.url)
    if (!iconFile) continue
    removeIcon(site.iconFile)
    site.iconFile = iconFile
    site.iconSource = 'auto'
    changed = true
  }
  if (changed) writeSites(sites)
  return listSites()
}

/** Persists a new tile order from the Sites grid drag-and-drop. */
export function reorderSites(ids: string[]): Site[] {
  const sites = readSites()
  const byId = new Map(sites.map((site) => [site.id, site]))
  const ordered: StoredSite[] = []
  for (const id of ids) {
    const site = byId.get(id)
    if (site && !ordered.includes(site)) ordered.push(site)
  }
  // Keep any site the renderer didn't know about instead of dropping it.
  for (const site of sites) {
    if (!ordered.includes(site)) ordered.push(site)
  }
  writeSites(ordered)
  return listSites()
}

function toFolder(stored: StoredFolder): SiteFolder {
  return { id: stored.id, name: stored.name, createdAt: stored.createdAt }
}

export function listFolders(): SiteFolder[] {
  return readFolders().map(toFolder)
}

function snapshot(): FolderSnapshot {
  return { sites: listSites(), folders: listFolders() }
}

/**
 * Drops folders with fewer than two members and clears orphan folder ids.
 * Mutates the site list in place and returns the folders that survive.
 */
function pruneFolders(sites: StoredSite[], folders: StoredFolder[]): StoredFolder[] {
  const folderIds = new Set(folders.map((folder) => folder.id))
  for (const site of sites) {
    if (site.folderId && !folderIds.has(site.folderId)) site.folderId = undefined
  }
  const counts = new Map<string, number>()
  for (const site of sites) {
    if (site.folderId) counts.set(site.folderId, (counts.get(site.folderId) ?? 0) + 1)
  }
  const kept = folders.filter((folder) => (counts.get(folder.id) ?? 0) >= 2)
  const keptIds = new Set(kept.map((folder) => folder.id))
  for (const site of sites) {
    if (site.folderId && !keptIds.has(site.folderId)) site.folderId = undefined
  }
  return kept
}

/** Dropping a site on another creates a folder (or adds to its folder). */
export function createSiteFolder(siteId: string, targetSiteId: string): FolderSnapshot {
  const sites = readSites()
  const folders = readFolders()
  const dragged = sites.find((site) => site.id === siteId)
  const target = sites.find((site) => site.id === targetSiteId)
  if (!dragged || !target) throw new Error('Site not found.')
  if (dragged.id === target.id) return snapshot()
  // Already sitting in the same folder — nothing to do.
  if (dragged.folderId && dragged.folderId === target.folderId) return snapshot()

  let folderId = target.folderId
  if (!folderId) {
    folderId = randomUUID()
    folders.push({ id: folderId, name: 'New folder', createdAt: Date.now() })
    target.folderId = folderId
  }

  const remaining = sites.filter((site) => site.id !== dragged.id)
  dragged.folderId = folderId
  // Keep members contiguous so the folder occupies one grid slot.
  const lastMember = [...remaining].reverse().find((site) => site.folderId === folderId) ?? target
  const index = remaining.findIndex((site) => site.id === lastMember.id)
  remaining.splice(index + 1, 0, dragged)

  const kept = pruneFolders(remaining, folders)
  writeSites(remaining)
  writeFolders(kept)
  return snapshot()
}

export function addSiteToFolder(folderId: string, siteId: string): FolderSnapshot {
  const sites = readSites()
  const folders = readFolders()
  if (!folders.some((folder) => folder.id === folderId)) throw new Error('Folder not found.')
  const dragged = sites.find((site) => site.id === siteId)
  if (!dragged) throw new Error('Site not found.')
  if (dragged.folderId === folderId) return snapshot()

  const remaining = sites.filter((site) => site.id !== siteId)
  dragged.folderId = folderId
  const lastMember = [...remaining].reverse().find((site) => site.folderId === folderId)
  const index = lastMember ? remaining.findIndex((site) => site.id === lastMember.id) : remaining.length - 1
  remaining.splice(index + 1, 0, dragged)

  const kept = pruneFolders(remaining, folders)
  writeSites(remaining)
  writeFolders(kept)
  return snapshot()
}

export function removeSiteFromFolder(siteId: string): FolderSnapshot {
  const sites = readSites()
  const site = sites.find((entry) => entry.id === siteId)
  if (!site) throw new Error('Site not found.')
  site.folderId = undefined
  const kept = pruneFolders(sites, readFolders())
  writeSites(sites)
  writeFolders(kept)
  return snapshot()
}

export function renameSiteFolder(folderId: string, name: string): SiteFolder[] {
  const folders = readFolders()
  const folder = folders.find((entry) => entry.id === folderId)
  if (!folder) throw new Error('Folder not found.')
  const trimmed = name.trim().slice(0, 40)
  folder.name = trimmed || 'New folder'
  writeFolders(folders)
  return listFolders()
}

export function ungroupSiteFolder(folderId: string): FolderSnapshot {
  const sites = readSites()
  for (const site of sites) {
    if (site.folderId === folderId) site.folderId = undefined
  }
  writeSites(sites)
  writeFolders(readFolders().filter((folder) => folder.id !== folderId))
  return snapshot()
}

export function removeSite(id: string): Site[] {
  const sites = readSites()
  const site = sites.find((entry) => entry.id === id)
  if (site) removeIcon(site.iconFile)
  const remaining = sites.filter((entry) => entry.id !== id)
  const kept = pruneFolders(remaining, readFolders())
  writeSites(remaining)
  writeFolders(kept)
  return listSites()
}
