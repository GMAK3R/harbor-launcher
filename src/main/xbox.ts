import { execFile } from 'child_process'
import { existsSync, readFileSync, readdirSync } from 'fs'
import { isAbsolute, join, normalize } from 'path'
import { net } from 'electron'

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
const MAX_GAMING_ROOT = 64 * 1024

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

export interface XboxScanResult {
  apps: XboxApp[]
  error?: string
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
  if (process.platform !== 'win32') return { apps: [] }

  const roots = options.roots ?? xboxLibraryRoots()
  if (roots.length === 0) return { apps: [] }

  const families = options.families ?? (await packageFamilies())
  if (families.size === 0) {
    return { apps: [], error: 'Xbox app packages could not be read on this PC.' }
  }

  const apps: XboxApp[] = []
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
      if (!matchedName) continue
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

  apps.sort((a, b) => a.name.localeCompare(b.name))
  return { apps }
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
      .map((image) => image.Url as string)
      .slice(0, 8)

    const product: XboxProduct = {
      title: root.Title ? decodeEntities(root.Title) : undefined,
      description: root.Description
        ? decodeEntities(root.Description)
        : root.ShortDescription
          ? decodeEntities(root.ShortDescription)
          : undefined,
      posterUrl: poster?.Url,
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
