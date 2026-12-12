import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { Readable } from 'stream'
import { StringDecoder } from 'string_decoder'
import { net } from 'electron'
import yauzl from 'yauzl'
import type { Game, LaunchBoxInfo } from '../shared/types'
import {
  COVER_VERSION,
  dataDir,
  isWideArt,
  isWideCover,
  readGames,
  removeIcon,
  saveCoverFromBuffer,
  toGame,
  writeGames
} from './store'

/**
 * Missing box art fallback, using the same database LaunchBox ships with.
 *
 * LaunchBox publishes its metadata as a single zip:
 *   https://gamesdb.launchbox-app.com/Metadata.zip   (~110 MB)
 * which contains `Metadata.xml` with per-game rows (`<Name>`, `<Platform>`,
 * `<DatabaseID>`) and, further down, `<GameImage>` rows whose `FileName` maps
 * to `https://images.launchbox-app.com/<FileName>`.
 *
 * We download it only when the user asks, stream-parse it into a compact index
 * of PC titles -> box art filename, and then fill covers that Steam, Epic and
 * the user's own files could not provide.
 */

const METADATA_URL = 'https://gamesdb.launchbox-app.com/Metadata.zip'
const IMAGE_BASE = 'https://images.launchbox-app.com/'
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

interface LaunchBoxIndex {
  version: 1
  builtAt: number
  /** normalized title -> image file name */
  games: Record<string, string>
}

interface GameRow {
  name: string
  platform: string
}

let building = false

function launchboxDir(): string {
  const dir = join(dataDir(), 'launchbox')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function indexPath(): string {
  return join(launchboxDir(), 'index.json')
}

function readIndex(): LaunchBoxIndex | null {
  try {
    const parsed = JSON.parse(readFileSync(indexPath(), 'utf8')) as LaunchBoxIndex
    if (parsed && parsed.games && typeof parsed.games === 'object') return parsed
    return null
  } catch {
    return null
  }
}

export function getLaunchBoxInfo(): LaunchBoxInfo {
  const index = readIndex()
  return {
    ready: Boolean(index),
    games: index ? Object.keys(index.games).length : 0,
    builtAt: index?.builtAt ?? null,
    building
  }
}

export function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim()
}

async function downloadMetadata(target: string): Promise<void> {
  const response = await net.fetch(METADATA_URL, { headers: { 'User-Agent': USER_AGENT } })
  if (!response.ok || !response.body) {
    throw new Error(`LaunchBox download failed (${response.status}).`)
  }
  await new Promise<void>((resolve, reject) => {
    const file = createWriteStream(target)
    const stream = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])
    stream.on('error', reject)
    file.on('error', reject)
    file.on('finish', () => resolve())
    stream.pipe(file)
  })
}

interface ParsedMetadata {
  games: Map<string, GameRow>
  /** DatabaseID -> preferred "Box - Front" image file */
  images: Map<string, string>
}

/** Streams `Metadata.xml` and keeps only PC games and their front box art. */
function parseMetadata(zipPath: string): Promise<ParsedMetadata> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openError, zipfile) => {
      if (openError || !zipfile) {
        reject(openError ?? new Error('LaunchBox metadata could not be opened.'))
        return
      }

      let settled = false
      const fail = (error: Error): void => {
        if (settled) return
        settled = true
        try {
          zipfile.close()
        } catch {
          // already closed
        }
        reject(error)
      }

      zipfile.on('error', fail)
      zipfile.on('entry', (entry) => {
        if (entry.fileName !== 'Metadata.xml') {
          zipfile.readEntry()
          return
        }
        zipfile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            fail(streamError ?? new Error('LaunchBox metadata could not be read.'))
            return
          }
          collectMetadata(stream)
            .then((result) => {
              if (settled) return
              settled = true
              resolve(result)
            })
            .catch(fail)
        })
      })
      zipfile.readEntry()
    })
  })
}

function collectMetadata(stream: NodeJS.ReadableStream): Promise<ParsedMetadata> {
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8')
    const games = new Map<string, GameRow>()
    const imageScores = new Map<string, { file: string; score: number }>()
    let buffer = ''

    const consume = (): void => {
      let lastEnd = 0
      for (const match of buffer.matchAll(/<(Game|GameImage)>([\s\S]*?)<\/\1>/g)) {
        lastEnd = (match.index ?? 0) + match[0].length
        const kind = match[1]
        const body = match[2]

        if (kind === 'Game') {
          const platform = decodeXml(/<Platform>([^<]*)<\/Platform>/.exec(body)?.[1] ?? '')
          // Only PC platforms are useful for a desktop launcher.
          if (!/windows|dos/i.test(platform)) continue
          const dbId = /<DatabaseID>(\d+)<\/DatabaseID>/.exec(body)?.[1]
          const name = /<Name>([^<]*)<\/Name>/.exec(body)?.[1]
          if (dbId && name) games.set(dbId, { name: decodeXml(name), platform })
          continue
        }

        const type = /<Type>([^<]*)<\/Type>/.exec(body)?.[1] ?? ''
        if (!/box\s*-\s*front/i.test(type)) continue
        const dbId = /<DatabaseID>(\d+)<\/DatabaseID>/.exec(body)?.[1]
        const file = /<FileName>([^<]*)<\/FileName>/.exec(body)?.[1]
        if (!dbId || !file || !games.has(dbId)) continue
        const region = /<Region>([^<]*)<\/Region>/.exec(body)?.[1] ?? ''
        const score = /world/i.test(region)
          ? 3
          : /usa|north america/i.test(region)
            ? 2
            : /europe/i.test(region)
              ? 1
              : 0
        const existing = imageScores.get(dbId)
        if (!existing || score > existing.score) {
          imageScores.set(dbId, { file: decodeXml(file), score })
        }
      }
      if (lastEnd > 0) buffer = buffer.slice(lastEnd)
    }

    stream.on('data', (chunk: Buffer) => {
      buffer += decoder.write(chunk)
      consume()
    })
    stream.on('end', () => {
      buffer += decoder.end()
      consume()
      const images = new Map<string, string>()
      for (const [dbId, entry] of imageScores) images.set(dbId, entry.file)
      resolve({ games, images })
    })
    stream.on('error', reject)
  })
}

export async function buildLaunchBoxIndex(): Promise<LaunchBoxInfo> {
  if (building) throw new Error('The LaunchBox metadata is already being built.')
  building = true
  const zipPath = join(launchboxDir(), 'Metadata.zip')
  try {
    await downloadMetadata(zipPath)
    const parsed = await parseMetadata(zipPath)

    const byTitle = new Map<string, { file: string; platformScore: number }>()
    for (const [dbId, game] of parsed.games) {
      const file = parsed.images.get(dbId)
      if (!file) continue
      const key = normalizeTitle(game.name)
      if (!key) continue
      const platformScore = /windows/i.test(game.platform) ? 2 : 1
      const existing = byTitle.get(key)
      if (!existing || platformScore > existing.platformScore) {
        byTitle.set(key, { file, platformScore })
      }
    }

    const games: Record<string, string> = {}
    for (const [title, entry] of byTitle) games[title] = entry.file

    const index: LaunchBoxIndex = { version: 1, builtAt: Date.now(), games }
    writeFileSync(indexPath(), JSON.stringify(index))
  } finally {
    building = false
    try {
      if (existsSync(zipPath)) rmSync(zipPath)
    } catch {
      // Keeping the zip around is harmless.
    }
  }
  return getLaunchBoxInfo()
}

const IGNORED_TOKENS = new Set([
  'the',
  'a',
  'an',
  'of',
  'and',
  'edition',
  'deluxe',
  'definitive',
  'beta',
  'tech',
  'public',
  'testing',
  'test',
  'pre',
  'game',
  'editor',
  'resource',
  'archiver',
  'season',
  'remastered'
])

const ROMAN_TOKENS: Record<string, string> = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10'
}

function normalizeToken(token: string): string {
  return ROMAN_TOKENS[token] ?? token
}

function tokenize(value: string): string[] {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((token) => token && !IGNORED_TOKENS.has(token))
    .map(normalizeToken)
}

/**
 * LaunchBox portrait art URL for a title. Falls back to the base game when a
 * store name carries a subtitle, beta label, or tool suffix that the database
 * doesn't use (e.g. "The Outer Worlds: Murder on Eridanos" -> base cover).
 */
export function lookupLaunchBoxArt(title: string): string | null {
  const index = readIndex()
  if (!index) return null
  const toUrl = (file: string): string => `${IMAGE_BASE}${encodeURIComponent(file)}`

  const exact = index.games[normalizeTitle(title)]
  if (exact) return toUrl(exact)

  const baseTitle = title.split(':')[0]
  if (baseTitle !== title) {
    const baseExact = index.games[normalizeTitle(baseTitle)]
    if (baseExact) return toUrl(baseExact)
  }

  const tokens = tokenize(title)
  if (tokens.length < 2) return null

  // Try the full name first, then progressively drop trailing words so DLC,
  // season, beta, and tool suffixes still resolve to the base game's cover.
  for (let count = tokens.length; count >= 2; count -= 1) {
    const probe = tokens.slice(0, count)
    let best: { file: string; length: number } | null = null
    for (const [key, file] of Object.entries(index.games)) {
      const candidateTokens = key.split(' ').map(normalizeToken)
      if (!probe.every((token) => candidateTokens.includes(token))) continue
      // Prefer the shortest matching key: the closest to the base game.
      if (!best || candidateTokens.length < best.length) {
        best = { file, length: candidateTokens.length }
      }
    }
    if (best) return toUrl(best.file)
  }
  return null
}

function fetchImage(url: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    net
      .fetch(url, { signal: controller.signal, headers: { 'User-Agent': USER_AGENT } })
      .then(async (response) => {
        if (!response.ok) return resolve(null)
        const buffer = Buffer.from(await response.arrayBuffer())
        resolve(buffer.length > 512 && buffer.length < 20_000_000 ? buffer : null)
      })
      .catch(() => resolve(null))
      .finally(() => clearTimeout(timer))
  })
}

/**
 * Fills covers that the official launchers could not provide. Installed entries
 * get a saved cover; owned store entries are left to the store catalog so their
 * artwork stays official.
 */
export async function fillMissingBoxArt(): Promise<{ filled: number; games: Game[] }> {
  const index = readIndex()
  if (!index) throw new Error('Download the LaunchBox metadata first.')

  const games = readGames()
  let filled = 0
  for (const game of games) {
    if (game.installed === false) continue
    // Landscape art (Steam headers) counts as missing: LaunchBox has real box art.
    const wide =
      game.coverWide === true || (game.coverFile ? isWideCover(game.coverFile) : false)
    if (game.coverFile && !wide) continue
    const file = index.games[normalizeTitle(game.name)]
    if (!file) continue
    const buffer = await fetchImage(`${IMAGE_BASE}${encodeURIComponent(file)}`)
    if (!buffer) continue
    const saved = saveCoverFromBuffer(buffer)
    if (!saved) continue
    if (game.coverFile) removeIcon(game.coverFile)
    game.coverFile = saved
    game.coverVersion = COVER_VERSION
    game.coverWide = isWideArt(buffer) || undefined
    filled += 1
  }

  if (filled > 0) writeGames(games)
  return { filled, games: games.map(toGame) }
}

/** Used by the store scan: quietly fills gaps when the index is already built. */
export async function fillMissingBoxArtQuiet(): Promise<void> {
  if (!readIndex()) return
  try {
    await fillMissingBoxArt()
  } catch {
    // Metadata fallback is best-effort.
  }
}
