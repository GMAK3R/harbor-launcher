import { app, BrowserWindow } from 'electron'
import { execFile } from 'child_process'
import fs from 'fs'
import { basename, dirname, extname, join } from 'path'

/**
 * Playtime tracking.
 *
 * Harbor watches the processes a game starts and counts the seconds it spends
 * running; Steam's own counter is imported on top for Steam titles, because
 * Steam already records every launch (including the ones Harbor starts).
 * The two are merged with `max()` rather than added, so a Steam game played
 * through Harbor can't be counted twice.
 */

/** How often the process list is checked while a game is running. */
const POLL_MS = 5000
/** Empty polls in a row before a session ends (15 s of grace). */
const MISS_LIMIT = 3
/** A launch that never shows a process stops being watched after this long. */
const START_GRACE_MS = 3 * 60 * 1000
/** Writes are batched so a busy tick doesn't hammer the disk. */
const WRITE_DELAY_MS = 4000

/**
 * Processes that belong to a launcher rather than a game. They can sit inside
 * a game's install folder (or share it), and counting them would keep a
 * session alive long after the game closed.
 */
const LAUNCHER_PROCESSES = new Set([
  'steam.exe',
  'steamwebhelper.exe',
  'epicgameslauncher.exe',
  'galaxyclient.exe',
  'galaxylauncher.exe',
  'eadesktop.exe',
  'origin.exe',
  'battle.net.exe',
  'ubisoftconnect.exe',
  'upc.exe',
  'rockstarlauncher.exe',
  'socialclubhelper.exe',
  'explorer.exe',
  'harbor.exe',
  'powershell.exe',
  'conhost.exe',
  'cmd.exe'
])

/** Folders that are too broad to prove anything about which game is running. */
const SYSTEM_DIRS = new Set([
  'c:\\windows',
  'c:\\windows\\system32',
  'c:\\windows\\syswow64',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata'
])

interface PlaytimeRecord {
  /** Seconds Harbor has watched this game run. */
  tracked: number
  /** Seconds the game's own launcher reports for it. */
  client?: number
  /** Which launcher that number came from, e.g. "Steam" or "GOG Galaxy". */
  clientLabel?: string
  /** Epoch ms of the last time the game was seen running. */
  lastPlayed?: number
  /** How many launches Harbor has watched. */
  sessions?: number
}

interface PlaytimeFile {
  version: 1
  games: Record<string, PlaytimeRecord>
}

interface Matchers {
  /** Install folders; a process inside one of them is this game. */
  dirs: string[]
  /** Executable names, used only when no usable folder was found. */
  names: string[]
}

interface PlaySession {
  key: string
  matchers: Matchers
  /** Last moment already credited to the game. */
  lastTick: number
  startedAt: number
  seen: boolean
  misses: number
}

export interface PlaytimeInfo {
  /** Total seconds played, Harbor's own time merged with the client's counter. */
  total: number
  lastPlayedAt?: number
  /** Launcher that supplied the number when it beats Harbor's own count. */
  source?: string
}

const sessions = new Map<string, PlaySession>()
let cache: PlaytimeFile | null = null
let pollTimer: NodeJS.Timeout | null = null
let writeTimer: NodeJS.Timeout | null = null
let polling = false

function statsFile(): string {
  const dir = join(app.getPath('userData'), 'data')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return join(dir, 'playtime.json')
}

function emptyFile(): PlaytimeFile {
  return { version: 1, games: {} }
}

function stats(): PlaytimeFile {
  if (cache) return cache
  try {
    const raw = JSON.parse(fs.readFileSync(statsFile(), 'utf8')) as Partial<PlaytimeFile>
    cache =
      raw && typeof raw === 'object' && raw.games && typeof raw.games === 'object'
        ? { version: 1, games: raw.games }
        : emptyFile()
  } catch {
    cache = emptyFile()
  }

  // v0.45 wrote Steam's counter to `steam`; the field is now shared by every
  // launcher that reports playtime, so fold the old value in.
  for (const saved of Object.values(cache.games)) {
    const legacy = saved as PlaytimeRecord & { steam?: number }
    if (typeof legacy.steam === 'number' && !(legacy.client ?? 0)) {
      legacy.client = legacy.steam
      legacy.clientLabel = 'Steam'
    }
    delete legacy.steam
  }
  return cache
}

function record(key: string): PlaytimeRecord {
  const file = stats()
  const existing = file.games[key]
  if (existing) {
    if (typeof existing.tracked !== 'number' || !Number.isFinite(existing.tracked)) {
      existing.tracked = 0
    }
    return existing
  }
  const created: PlaytimeRecord = { tracked: 0 }
  file.games[key] = created
  return created
}

function persistNow(): void {
  try {
    fs.writeFileSync(statsFile(), JSON.stringify(stats(), null, 2), 'utf8')
  } catch {
    // A read-only profile shouldn't break launching.
  }
}

function persistSoon(): void {
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    persistNow()
  }, WRITE_DELAY_MS)
}

/**
 * Stable key for a library entry: store games keep their time if they are
 * removed and scanned back in, hand-added entries use their own id.
 */
export function playtimeKey(game: {
  id: string
  source?: string
  storeId?: string
}): string {
  return game.source && game.storeId ? `${game.source}:${game.storeId}` : game.id
}

export function playtimeInfo(game: {
  id: string
  source?: string
  storeId?: string
}): PlaytimeInfo {
  const saved = stats().games[playtimeKey(game)]
  if (!saved) return { total: 0 }
  const tracked = Math.round(saved.tracked)
  const client = Math.round(saved.client ?? 0)
  const total = Math.max(tracked, client)
  return {
    total,
    lastPlayedAt: saved.lastPlayed,
    // Only credit the launcher when its number is the one on screen.
    source: client > 0 && client >= total ? saved.clientLabel ?? undefined : undefined
  }
}

/**
 * Records the playtime a game's own launcher reports. The counter only ever
 * grows, and it is merged with Harbor's tracking by `max()` rather than
 * summed, so the same session can't be counted twice.
 */
export function setClientPlaytime(
  key: string,
  seconds: number,
  label: string,
  lastPlayedAt?: number
): void {
  if (!key) return
  const saved = record(key)
  let changed = false
  if (Number.isFinite(seconds) && seconds > 0) {
    const next = Math.round(seconds)
    if (next > (saved.client ?? 0)) {
      saved.client = next
      saved.clientLabel = label
      changed = true
    }
  }
  if (lastPlayedAt && lastPlayedAt > (saved.lastPlayed ?? 0)) {
    saved.lastPlayed = lastPlayedAt
    changed = true
  }
  if (changed) persistSoon()
}

function normalizePath(value: string): string {
  return value.replace(/\u0000/g, '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

function matchersFor(game: {
  exePath?: string
  installPath?: string
}): Matchers {
  const dirs = new Set<string>()
  const names = new Set<string>()
  const profile = process.env.USERPROFILE ? normalizePath(process.env.USERPROFILE) : null

  const addDir = (dir?: string): void => {
    if (!dir) return
    const path = normalizePath(dir)
    if (path.length <= 3) return
    if (SYSTEM_DIRS.has(path)) return
    if (path.includes('\\windows\\') || path.endsWith('\\windows')) return
    if (profile && path === profile) return
    dirs.add(path)
  }

  if (game.exePath) {
    const name = basename(game.exePath, extname(game.exePath)).toLowerCase()
    if (name) names.add(name)
    addDir(dirname(game.exePath))
  }
  addDir(game.installPath)

  return { dirs: [...dirs], names: [...names] }
}

function powershellPath(): string {
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  const full = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return fs.existsSync(full) ? full : 'powershell.exe'
}

/** Every running executable path the current user can see. */
function listProcessPaths(): Promise<string[]> {
  const script =
    'Get-Process -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Path } catch { } }'
  return new Promise((resolve) => {
    execFile(
      powershellPath(),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout) {
          resolve([])
          return
        }
        resolve(
          stdout
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
        )
      }
    )
  })
}

function isRunning(session: PlaySession, paths: string[]): boolean {
  for (const raw of paths) {
    const path = normalizePath(raw)
    const name = basename(path)
    if (LAUNCHER_PROCESSES.has(name)) continue
    if (session.matchers.dirs.some((dir) => path.startsWith(`${dir}\\`))) return true
    if (
      session.matchers.dirs.length === 0 &&
      session.matchers.names.includes(name.replace(/\.exe$/, ''))
    ) {
      return true
    }
  }
  return false
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('games:changed')
  }
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function ensurePolling(): void {
  if (pollTimer) return
  pollTimer = setInterval(() => void poll(), POLL_MS)
  // Timers must not keep the app alive on their own.
  pollTimer.unref?.()
}

async function poll(): Promise<void> {
  if (polling || sessions.size === 0) return
  polling = true
  try {
    const paths = await listProcessPaths()
    const now = Date.now()
    let changed = false

    for (const session of [...sessions.values()]) {
      const saved = record(session.key)
      if (isRunning(session, paths)) {
        const delta = (now - session.lastTick) / 1000
        if (delta > 0) {
          saved.tracked += delta
          changed = true
        }
        session.lastTick = now
        session.seen = true
        session.misses = 0
        saved.lastPlayed = now
        continue
      }

      if (session.seen) {
        session.misses += 1
        if (session.misses >= MISS_LIMIT) {
          sessions.delete(session.key)
          changed = true
          broadcast()
        }
        continue
      }

      // The game never produced a process we could see: stop watching it, but
      // keep the launch time so "last played" stays honest.
      if (now - session.startedAt > START_GRACE_MS) {
        sessions.delete(session.key)
      }
    }

    if (changed) persistSoon()
  } finally {
    polling = false
    if (sessions.size === 0) stopPolling()
  }
}

function startSession(game: {
  id: string
  source?: string
  storeId?: string
  exePath?: string
  installPath?: string
}): void {
  const key = playtimeKey(game)
  const now = Date.now()
  const saved = record(key)
  saved.lastPlayed = now
  saved.sessions = (saved.sessions ?? 0) + 1

  sessions.set(key, {
    key,
    matchers: matchersFor(game),
    lastTick: now,
    startedAt: now,
    seen: false,
    misses: 0
  })

  persistSoon()
  ensurePolling()
  // Check right away so a game that is already running is credited immediately.
  void poll()
}

/** Starts counting time for a game Harbor just launched. */
export function startPlaySession(game: {
  id: string
  source?: string
  storeId?: string
  exePath?: string
  installPath?: string
}): void {
  startSession(game)
}

/** Credits any time still in flight and writes the file before the app quits. */
export function flushPlaySessions(): void {
  const now = Date.now()
  for (const session of sessions.values()) {
    if (!session.seen) continue
    const saved = record(session.key)
    const delta = (now - session.lastTick) / 1000
    if (delta > 0) saved.tracked += delta
    saved.lastPlayed = now
  }
  sessions.clear()
  stopPolling()
  if (writeTimer) {
    clearTimeout(writeTimer)
    writeTimer = null
  }
  persistNow()
}

