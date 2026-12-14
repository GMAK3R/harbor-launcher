import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { isAbsolute, join, normalize } from 'path'
import { net } from 'electron'
import { dataDir } from './store'

/**
 * Xbox app / PC Game Pass games.
 *
 * The Xbox app installs each title as `<library>\<Title>\Content`, with the
 * package manifest (`MicrosoftGame.config` and/or `AppxManifest.xml`) sitting
 * right there in Content. That makes the whole library readable without going
 * through `C:\Program Files\WindowsApps`.
 *
 * Games launch through the Start-menu style app id
 * `shell:AppsFolder\<package family name>!<application id>`, which is how the
 * Xbox app itself starts them (and the only way MSIX games run with their
 * licensing intact). The package family name comes from Get-AppxPackage:
 * matching the manifest's Identity name is more reliable than recomputing
 * Windows' publisher hash.
 */

const XBOX_STORE_API = 'https://storeedgefd.dsx.mp.microsoft.com/v9.0/products'
const XBOX_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const PRODUCT_CACHE_MS = 10 * 60 * 1000
const OWNED_CACHE_MS = 12 * 60 * 60 * 1000
const MAX_GAMING_ROOT = 64 * 1024
const CATALOG_CHUNK = 20
const CATALOG_WORKERS = 4
const CATALOG_DEADLINE_MS = 25000
const JUNK_OWNED_TITLE =
  /\b(launcher|insider|demo|trial|soundtrack|art ?book|upgrade kit|season pass|expansion pass)\b/i

export interface XboxApp {
  identityName: string
  appId: string
  /** `<package family name>!<application id>` for shell:AppsFolder. */
  launchTarget: string
  name: string
  /** The readable `<Title>\Content` folder. */
  installPath: string
  /** Microsoft Store product id (9N…), when the manifest declares one. */
  storeId?: string
  /** A package logo in Content, used when the Store has no poster art. */
  coverPath?: string
}

export interface XboxProduct {
  title?: string
  description?: string
  posterUrl?: string
  images: string[]
}

export interface XboxPartial {
  name: string
  /** Store product id, when the manifest declares one. */
  storeId?: string
  /** Library folder the partial install left behind. */
  installPath: string
}

export interface XboxScanResult {
  apps: XboxApp[]
  /**
   * Library folders whose package isn't registered with Windows — a paused or
   * incomplete download. They are surfaced as installable so the game can be
   * repaired instead of disappearing from the library.
   */
  partial: XboxPartial[]
  error?: string
}

export interface XboxOwnedGame {
  productId: string
  title: string
  description?: string
  posterUrl?: string
}

interface ProductCacheEntry {
  at: number
  product: XboxProduct | null
}

const productCache = new Map<string, ProductCacheEntry>()

function runPowerShell(script: string, timeout = 20000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : String(stdout))
    )
  })
}

/**
 * `.GamingRoot` on a drive: "RGBX", a uint32 path count, then that many
 * null-terminated UTF-16LE paths relative to the drive root.
 */
export function parseGamingRoot(bytes: Buffer): string[] {
  if (bytes.length < 8 || bytes.length > MAX_GAMING_ROOT) return []
  if (bytes.toString('latin1', 0, 4) !== 'RGBX') return []
  const count = bytes.readUInt32LE(4)
  if (count === 0 || count > 64) return []

  const paths: string[] = []
  let offset = 8
  for (let index = 0; index < count && offset + 1 < bytes.length; index += 1) {
    let end = offset
    while (end + 1 < bytes.length && !(bytes[end] === 0 && bytes[end + 1] === 0)) end += 2
    const value = bytes.toString('utf16le', offset, end).replace(/\0+$/, '')
    if (value) paths.push(value)
    offset = end + 2
  }
  return paths
}

/** Every folder the Xbox app installs games to, across all local drives. */
export function xboxLibraryRoots(): string[] {
  if (process.platform !== 'win32') return []
  const roots = new Set<string>()

  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const drive = `${letter}:\\`
    if (!existsSync(drive)) continue

    const gamingRoot = join(drive, '.GamingRoot')
    if (existsSync(gamingRoot)) {
      try {
        for (const listed of parseGamingRoot(readFileSync(gamingRoot))) {
          const absolute = normalize(isAbsolute(listed) ? listed : join(drive, listed))
          if (existsSync(absolute)) roots.add(absolute)
        }
      } catch {
        // An unreadable marker just means the default folder below is used.
      }
    }

    const fallback = join(drive, 'XboxGames')
    if (existsSync(fallback)) roots.add(normalize(fallback))
  }

  // Games with mods enabled are registered from a readable copy here.
  const modifiable = join(
    process.env['ProgramFiles'] ?? 'C:\\Program Files',
    'ModifiableWindowsApps'
  )
  if (existsSync(modifiable)) roots.add(normalize(modifiable))

  return [...roots]
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim()
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)
  return match ? decodeEntities(match[1]) : undefined
}

function cleanName(value: string): string {
  return decodeEntities(value)
    .replace(/[®™©]/g, '')
    .replace(/^ms-resource:.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function readTextFile(file: string): string {
  try {
    return readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}

function propertiesDisplayName(manifest: string): string | undefined {
  const properties = /<Properties\b[\s\S]*?<\/Properties>/i.exec(manifest)?.[0]
  if (!properties) return undefined
  const value = /<DisplayName>\s*([^<]+?)\s*<\/DisplayName>/i.exec(properties)?.[1]
  return value && !/^ms-resource:/i.test(value.trim()) ? value.trim() : undefined
}

/** Package name -> package family name, as Windows sees the current user. */
async function packageFamilies(): Promise<Map<string, string>> {
  const output = await runPowerShell(
    'Get-AppxPackage -ErrorAction SilentlyContinue | ' +
      'Select-Object Name,PackageFamilyName | ConvertTo-Json -Compress'
  )
  const families = new Map<string, string>()
  if (!output) return families

  try {
    const parsed = JSON.parse(output) as
      | Array<{ Name?: string; PackageFamilyName?: string }>
      | { Name?: string; PackageFamilyName?: string }
    const entries = Array.isArray(parsed) ? parsed : [parsed]
    for (const entry of entries) {
      if (entry?.Name && entry.PackageFamilyName) {
        families.set(entry.Name.toLowerCase(), entry.PackageFamilyName)
      }
    }
  } catch {
    // PowerShell answered with something unexpected; treat it as "not found".
  }
  return families
}

interface ParsedManifest {
  identityName?: string
  manifestIdentityName?: string
  appId?: string
  name?: string
  storeId?: string
  logo?: string
}

interface InstalledPackage {
  name: string
  family?: string
  /** Package folder (usually a junction into the game's library). */
  location?: string
}

/** Every installed app package, for games that aren't under an XboxGames root. */
async function installedPackages(): Promise<InstalledPackage[]> {
  const output = await runPowerShell(
    'Get-AppxPackage -ErrorAction SilentlyContinue | Where-Object { -not $_.IsFramework } | ' +
      'Select-Object Name,PackageFamilyName,InstallLocation | ConvertTo-Json -Compress',
    30000
  )
  if (!output) return []
  try {
    type PackageRow = {
      Name?: string
      PackageFamilyName?: string
      InstallLocation?: string
    }
    const parsed = JSON.parse(output) as PackageRow[] | PackageRow
    const rows: PackageRow[] = Array.isArray(parsed) ? parsed : [parsed]
    const packages: InstalledPackage[] = []
    for (const entry of rows) {
      if (!entry?.Name) continue
      packages.push({
        name: entry.Name,
        family: entry.PackageFamilyName || undefined,
        location: entry.InstallLocation || undefined
      })
    }
    return packages
  } catch {
    return []
  }
}

function parseManifest(config: string, manifest: string): ParsedManifest {
  const configIdentity = /<Identity\b[^>]*>/i.exec(config)?.[0]
  const manifestIdentity = /<Identity\b[^>]*>/i.exec(manifest)?.[0]
  const identityName = configIdentity
    ? attribute(configIdentity, 'Name')
    : manifestIdentity
      ? attribute(manifestIdentity, 'Name')
      : undefined

  const applicationTag = /<Application\b[^>]*>/i.exec(manifest)?.[0]
  const appId = (applicationTag && attribute(applicationTag, 'Id')) || undefined

  const shellVisuals = /<ShellVisuals\b[^>]*>/i.exec(config)?.[0]
  const appVisuals = /<VisualElements\b[^>]*>/i.exec(manifest)?.[0]

  const name =
    (shellVisuals && attribute(shellVisuals, 'DefaultDisplayName')) ||
    propertiesDisplayName(manifest)

  const storeId = /<StoreId>\s*([^<]+?)\s*<\/StoreId>/i.exec(config)?.[1]?.trim()

  const logo =
    (shellVisuals && attribute(shellVisuals, 'Square480x480Logo')) ||
    (shellVisuals && attribute(shellVisuals, 'Square150x150Logo')) ||
    (shellVisuals && attribute(shellVisuals, 'StoreLogo')) ||
    (appVisuals && attribute(appVisuals, 'Square150x150Logo')) ||
    (appVisuals && attribute(appVisuals, 'Square44x44Logo')) ||
    undefined

  return {
    identityName: identityName?.trim(),
    manifestIdentityName: manifestIdentity ? attribute(manifestIdentity, 'Name')?.trim() : undefined,
    appId: appId?.trim(),
    name: name ? cleanName(name) : undefined,
    storeId: storeId || undefined,
    logo
  }
}

/**
 * Reads installed Xbox app games.
 *
 * `options.roots` and `options.families` exist for tests and for callers that
 * already know the layout; production uses the drive scan and Get-AppxPackage.
 */
export async function scanXbox(
  options: { roots?: string[]; families?: Map<string, string> } = {}
): Promise<XboxScanResult> {
  if (process.platform !== 'win32') return { apps: [], partial: [] }

  const roots = options.roots ?? xboxLibraryRoots()
  if (roots.length === 0) return { apps: [], partial: [] }

  const families = options.families ?? (await packageFamilies())
  if (families.size === 0) {
    return { apps: [], partial: [], error: 'Xbox app packages could not be read on this PC.' }
  }

  const apps: XboxApp[] = []
  const partial: XboxPartial[] = []
  const seen = new Set<string>()

  for (const root of roots) {
    let titles
    try {
      titles = readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of titles) {
      if (!entry.isDirectory()) continue

      const titleDir = join(root, entry.name)
      // XboxGames uses <Title>\Content; ModifiableWindowsApps holds the package
      // manifest directly in <Title>.
      const nested = join(titleDir, 'Content')
      const content = existsSync(nested) ? nested : titleDir

      const configFile = join(content, 'MicrosoftGame.config')
      const manifestFile = join(content, 'AppxManifest.xml')
      const hasConfig = existsSync(configFile)
      const hasManifest = existsSync(manifestFile)
      if (!hasConfig && !hasManifest) continue

      const parsed = parseManifest(
        hasConfig ? readTextFile(configFile) : '',
        hasManifest ? readTextFile(manifestFile) : ''
      )
      if (!parsed.identityName) continue

      // The registered package name normally matches the config; if a title's
      // two manifests disagree, fall back to the AppxManifest identity.
      const matchedName = [parsed.identityName, parsed.manifestIdentityName]
        .filter((value): value is string => Boolean(value))
        .find((value) => families.has(value.toLowerCase()))
      if (!matchedName) {
        // Windows has no package for this folder: a paused, partial, or broken
        // install. Keep the game visible so it can be repaired from the store.
        const partialName =
          parsed.name?.trim() ||
          entry.name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
        if (partialName && !/\blauncher$/i.test(partialName)) {
          partial.push({ name: partialName, storeId: parsed.storeId, installPath: content })
        }
        continue
      }
      const family = families.get(matchedName.toLowerCase())
      if (!family) continue

      const appId = parsed.appId ?? 'App'
      const launchTarget = `${family}!${appId}`
      if (seen.has(launchTarget)) continue

      const name =
        parsed.name && parsed.name.trim()
          ? parsed.name
          : entry.name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
      // Launchers live in the same library on some setups; they aren't games.
      if (!name || /\blauncher$/i.test(name)) continue

      let coverPath: string | undefined
      if (parsed.logo) {
        const candidate = join(content, parsed.logo)
        if (existsSync(candidate)) coverPath = candidate
      }

      seen.add(launchTarget)
      apps.push({
        identityName: matchedName,
        appId,
        launchTarget,
        name,
        installPath: content,
        storeId: parsed.storeId,
        coverPath
      })
    }
  }

  // Games registered as packages but living outside an XboxGames folder (for
  // example installed from the Microsoft Store app) are still games. Read
  // their package folder the same way, skipping anything already found.
  for (const pkg of await installedPackages()) {
    if (!pkg.family || !pkg.location) continue

    // Every Store app ships an AppxManifest, so only the GDK game marker is a
    // reliable signal that a package is a game.
    const configFile = join(pkg.location, 'MicrosoftGame.config')
    if (!existsSync(configFile)) continue
    const manifestFile = join(pkg.location, 'AppxManifest.xml')

    const parsed = parseManifest(
      readTextFile(configFile),
      existsSync(manifestFile) ? readTextFile(manifestFile) : ''
    )
    const appId = parsed.appId ?? 'App'
    const launchTarget = `${pkg.family}!${appId}`
    if (seen.has(launchTarget)) continue

    const name =
      parsed.name && parsed.name.trim()
        ? parsed.name
        : pkg.name.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!name || /\blauncher$/i.test(name)) continue

    let coverPath: string | undefined
    if (parsed.logo) {
      const candidate = join(pkg.location, parsed.logo)
      if (existsSync(candidate)) coverPath = candidate
    }

    seen.add(launchTarget)
    apps.push({
      identityName: parsed.identityName ?? pkg.name,
      appId,
      launchTarget,
      name,
      installPath: pkg.location,
      storeId: parsed.storeId,
      coverPath
    })
  }

  apps.sort((a, b) => a.name.localeCompare(b.name))
  partial.sort((a, b) => a.name.localeCompare(b.name))
  return { apps, partial }
}

/* ------------------------------------------------------------------ */
/* Store library: Game Pass / EA Play games you can install            */
/* ------------------------------------------------------------------ */

interface StoredEntitlement {
  ProductId?: string
  ProductKind?: string
  Status?: string
  SatisfyingProducts?: Array<{ Title?: string }>
}

interface StoredEntitlementFile {
  Entitlements?: StoredEntitlement[]
}

interface CatalogProduct {
  title: string
  description?: string
  poster?: string | null
}

interface CatalogEntry extends CatalogProduct {
  pc: boolean
  bundles: string[]
}

interface OwnedXboxCache {
  fetchedAt: number
  entitlementHash: string
  products: Record<string, CatalogProduct>
}

interface CatalogRaw {
  ProductId?: string
  LocalizedProperties?: Array<{
    ProductTitle?: string
    ProductDescription?: string
    ShortDescription?: string
    Images?: Array<{ ImagePurpose?: string; Uri?: string; Height?: number }>
  }>
  DisplaySkuAvailabilities?: Array<{
    Sku?: {
      Properties?: {
        Packages?: Array<{ PlatformDependencies?: Array<{ PlatformName?: string }> }>
        BundledSkus?: Array<{ BigId?: string }>
      }
    }
  }>
}

/** The Microsoft Store's cached entitlement files, one per signed-in account. */
function entitlementFiles(): string[] {
  const local = process.env.LOCALAPPDATA
  if (!local) return []
  const packages = join(local, 'Packages')
  let dirs: string[]
  try {
    dirs = readdirSync(packages)
  } catch {
    return []
  }

  const files: string[] = []
  for (const name of dirs) {
    if (!/^Microsoft\.(WindowsStore|StorePurchaseApp)_/i.test(name)) continue
    const cacheDir = join(packages, name, 'LocalCache')
    try {
      for (const file of readdirSync(cacheDir)) {
        if (/PersistentEntitlementsCache\.json$/i.test(file)) files.push(join(cacheDir, file))
      }
    } catch {
      // This package has no cache yet; try the next one.
    }
  }
  return files
}

/** Store product ids this account can install through Game Pass or EA Play. */
export function readOwnedEntitlementIds(): Set<string> {
  const ids = new Set<string>()
  for (const file of entitlementFiles()) {
    let parsed: StoredEntitlementFile
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8')) as StoredEntitlementFile
    } catch {
      continue
    }
    for (const item of parsed.Entitlements ?? []) {
      if (!item.ProductId || item.ProductKind !== 'Game' || item.Status !== 'Active') continue
      const satisfying = (item.SatisfyingProducts ?? []).map((entry) => entry.Title ?? '').join(' ')
      if (!/game pass|ea play/i.test(satisfying)) continue
      ids.add(item.ProductId)
    }
  }
  return ids
}

function cleanCatalogTitle(value: string): string {
  return decodeEntities(value)
    .replace(/[®™©]/g, '')
    .replace(/\s*\((?:PC|Windows)\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function absoluteImageUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  return url.startsWith('//') ? `https:${url}` : url
}

function pickPoster(
  images: Array<{ ImagePurpose?: string; Uri?: string; Height?: number }>
): string | undefined {
  const posters = images
    .filter((image) => image.ImagePurpose === 'Poster' && image.Uri)
    .sort((a, b) => (b.Height ?? 0) - (a.Height ?? 0))
  if (posters[0]?.Uri) return absoluteImageUrl(posters[0].Uri)
  return absoluteImageUrl(images.find((image) => image.ImagePurpose === 'BoxArt' && image.Uri)?.Uri)
}

async function fetchCatalogChunk(ids: string[]): Promise<Map<string, CatalogEntry>> {
  const entries = new Map<string, CatalogEntry>()
  if (ids.length === 0) return entries

  const response = await net.fetch(
    'https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=' +
      ids.map(encodeURIComponent).join(',') +
      '&market=US&languages=en-us&MS-CV=DGU1mcuYo0WMMp%2BF.1',
    {
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': XBOX_USER_AGENT }
    }
  )
  if (!response.ok) return entries

  const payload = (await response.json()) as { Products?: CatalogRaw[] }
  for (const product of payload.Products ?? []) {
    const id = product.ProductId
    const localized = (product.LocalizedProperties ?? [])[0]
    const title = cleanCatalogTitle(localized?.ProductTitle ?? '')
    if (!id || !title) continue

    let pc = false
    const bundles = new Set<string>()
    for (const sku of product.DisplaySkuAvailabilities ?? []) {
      const properties = sku.Sku?.Properties
      for (const pkg of properties?.Packages ?? []) {
        for (const dependency of pkg.PlatformDependencies ?? []) {
          if (String(dependency.PlatformName).toLowerCase() === 'windows.desktop') pc = true
        }
      }
      for (const bundled of properties?.BundledSkus ?? []) {
        if (bundled.BigId) bundles.add(bundled.BigId)
      }
    }

    const description = localized?.ProductDescription || localized?.ShortDescription
    entries.set(id, {
      title,
      description: description ? decodeEntities(description) : undefined,
      poster: pickPoster(localized?.Images ?? []) ?? null,
      pc,
      bundles: [...bundles]
    })
  }
  return entries
}

function catalogChunks(ids: string[]): string[][] {
  const chunks: string[][] = []
  for (let index = 0; index < ids.length; index += CATALOG_CHUNK) {
    chunks.push(ids.slice(index, index + CATALOG_CHUNK))
  }
  return chunks
}

async function runCatalogQueue(
  chunks: string[][],
  entries: Map<string, CatalogEntry>,
  deadline: number
): Promise<number> {
  let failed = 0
  const workers = Array.from({ length: CATALOG_WORKERS }, async () => {
    while (chunks.length > 0 && Date.now() < deadline) {
      const chunk = chunks.shift()
      if (!chunk) return
      try {
        const result = await fetchCatalogChunk(chunk)
        for (const [id, entry] of result) entries.set(id, entry)
      } catch {
        failed += 1
      }
    }
  })
  await Promise.all(workers)
  return failed
}

/**
 * Metadata for every PC-installable title in the account's Game Pass/EA Play
 * entitlements. Bundles (editions) are resolved through their primary child so
 * titles like Flight Simulator aren't dropped just because the bundle SKU has
 * no package of its own.
 */
async function fetchOwnedCatalog(
  ids: string[]
): Promise<{ products: Record<string, CatalogProduct>; complete: boolean } | null> {
  const deadline = Date.now() + CATALOG_DEADLINE_MS
  const entries = new Map<string, CatalogEntry>()
  let failed = await runCatalogQueue(catalogChunks(ids), entries, deadline)
  if (entries.size === 0) return null

  const children = new Set<string>()
  for (const entry of entries.values()) {
    if (entry.pc) continue
    for (const child of entry.bundles) {
      if (!entries.has(child)) children.add(child)
    }
  }

  if (children.size > 0 && Date.now() < deadline) {
    const childEntries = new Map<string, CatalogEntry>()
    const childFailed = await runCatalogQueue(
      catalogChunks([...children]),
      childEntries,
      deadline
    )
    if (childFailed > 0) failed += childFailed
    for (const entry of entries.values()) {
      if (!entry.pc && entry.bundles.some((child) => childEntries.get(child)?.pc)) {
        entry.pc = true
      }
    }
  }

  const products: Record<string, CatalogProduct> = {}
  for (const [id, entry] of entries) {
    if (!entry.pc || JUNK_OWNED_TITLE.test(entry.title)) continue
    products[id] = { title: entry.title, description: entry.description, poster: entry.poster }
  }
  if (Object.keys(products).length === 0) return null
  return { products, complete: failed === 0 }
}

function ownedCacheFile(): string {
  return join(dataDir(), 'xbox-owned.json')
}

function readOwnedCache(): OwnedXboxCache | null {
  try {
    const parsed = JSON.parse(readFileSync(ownedCacheFile(), 'utf8')) as OwnedXboxCache
    return parsed && parsed.products && typeof parsed.fetchedAt === 'number' ? parsed : null
  } catch {
    return null
  }
}

function writeOwnedCache(cache: OwnedXboxCache): void {
  try {
    writeFileSync(ownedCacheFile(), JSON.stringify(cache))
  } catch {
    // A read-only data folder just means the next scan refetches.
  }
}

/**
 * Game Pass / EA Play titles the account can install but hasn't installed yet.
 * Uses the Store's local entitlement cache (no account sign-in) plus the public
 * catalog for names and poster art, cached for half a day.
 */
export async function scanXboxOwned(
  installedProductIds: Set<string> = new Set(),
  installedNames: Set<string> = new Set()
): Promise<{ games: XboxOwnedGame[]; error?: string }> {
  if (process.platform !== 'win32') return { games: [] }

  const ids = readOwnedEntitlementIds()
  if (ids.size === 0) return { games: [] }

  const entitlementHash = createHash('sha1')
    .update([...ids].sort().join(','))
    .digest('hex')
  const cache = readOwnedCache()
  const fresh =
    cache &&
    cache.entitlementHash === entitlementHash &&
    Date.now() - cache.fetchedAt < OWNED_CACHE_MS

  let products: Record<string, CatalogProduct> | null = fresh ? cache.products : null
  if (!products) {
    const fetched = await fetchOwnedCatalog([...ids])
    if (fetched) {
      products = fetched.products
      // A partial catalog is still useful now, but force the next scan to retry.
      writeOwnedCache({
        fetchedAt: fetched.complete ? Date.now() : 0,
        entitlementHash,
        products
      })
    } else if (cache) {
      // Offline: a stale shelf beats no shelf.
      products = cache.products
    }
  }
  if (!products) {
    return { games: [], error: 'The Microsoft Store library could not be reached.' }
  }

  const games: XboxOwnedGame[] = []
  const seenTitles = new Set<string>()
  for (const [productId, product] of Object.entries(products)) {
    if (!ids.has(productId)) continue
    if (installedProductIds.has(productId)) continue
    const titleKey = normalizeTitle(product.title)
    if (installedNames.has(titleKey) || seenTitles.has(titleKey)) continue
    seenTitles.add(titleKey)
    games.push({
      productId,
      title: product.title,
      description: product.description,
      posterUrl: absoluteImageUrl(product.poster)
    })
  }
  games.sort((a, b) => a.title.localeCompare(b.title))
  return { games }
}

/** Public Microsoft Store catalog entry: box art, description, screenshots. */
export async function fetchXboxProduct(productId: string): Promise<XboxProduct | null> {
  const key = productId.trim()
  if (!key) return null

  const cached = productCache.get(key)
  if (cached && Date.now() - cached.at < PRODUCT_CACHE_MS) return cached.product

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await net.fetch(
      `${XBOX_STORE_API}/${encodeURIComponent(key)}` +
        '?market=US&locale=en-US&deviceFamily=Windows.Desktop',
      { signal: controller.signal, headers: { 'User-Agent': XBOX_USER_AGENT } }
    )
    if (!response.ok) {
      productCache.set(key, { at: Date.now(), product: null })
      return null
    }

    const payload = (await response.json()) as {
      Payload?: {
        Title?: string
        Description?: string
        ShortDescription?: string
        Images?: Array<{ ImageType?: string; Url?: string }>
      }
    }
    const root = payload.Payload
    if (!root) {
      productCache.set(key, { at: Date.now(), product: null })
      return null
    }

    const images = root.Images ?? []
    const poster =
      images.find((image) => image.ImageType === 'Poster' && image.Url) ??
      images.find((image) => image.ImageType === 'BoxArt' && image.Url)
    const screenshots = images
      .filter((image) => image.ImageType === 'screenshot' && image.Url)
      .map((image) => absoluteImageUrl(image.Url))
      .filter((url): url is string => Boolean(url))
      .slice(0, 8)

    const product: XboxProduct = {
      title: root.Title ? decodeEntities(root.Title) : undefined,
      description: root.Description
        ? decodeEntities(root.Description)
        : root.ShortDescription
          ? decodeEntities(root.ShortDescription)
          : undefined,
      posterUrl: absoluteImageUrl(poster?.Url),
      images: screenshots
    }
    productCache.set(key, { at: Date.now(), product })
    return product
  } catch {
    productCache.set(key, { at: Date.now(), product: null })
    return null
  } finally {
    clearTimeout(timer)
  }
}
