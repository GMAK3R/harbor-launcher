import { app, BrowserWindow } from 'electron'
import { execFile } from 'child_process'
import fs from 'fs'
import { basename, dirname, extname, join } from 'path'

/**
 * Playtime tracking.
 *
 * Two ways a session starts:
 *  - Harbor launched the game, so counting begins at the click.
 *  - The game was started somewhere else (Steam, Epic, a desktop shortcut).
 *    While Harbor runs it watches the installed library and starts a session
 *    once a game's process has been visible for a few seconds, crediting the
 *    time from the moment it was first seen.
 *
 * Processes are matched by install folder *and* by executable name, because
 * Windows hides the path of anything running elevated — which is how most
 * repacks and many store games launch. Steam's own counter is imported on top
 * for Steam titles; the two are merged with `max()` rather than added, so the
 * same session can't be counted twice.
 */

/** How often the process list is checked while a game is running. */
const POLL_MS = 5000
/** How often the library is scanned when nothing is running. */
const IDLE_POLL_MS = 20000
/** How long an outside-launched game must run before a session starts. */
const AMBIENT_CONFIRM_MS = 15000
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
  'steam',
  'steamwebhelper',
  'epicgameslauncher',
  'galaxyclient',
  'galaxylauncher',
  'eadesktop',
  'origin',
  'battle.net',
  'ubisoftconnect',
  'upc',
  'rockstarlauncher',
  'socialclubhelper',
  'explorer',
  'harbor',
  'powershell',
  'pwsh',
  'conhost',
  'cmd'
])

/**
 * Executable names that say nothing about which game is running. They are
 * skipped when a game is matched by process name, so a stray `launcher.exe`
 * or a lingering crash reporter can't keep someone else's session alive.
 */
const GENERIC_PROCESS_NAMES = new Set([
  'game',
  'launcher',
  'start',
  'run',
  'setup',
  'install',
  'uninstall',
  'unins000',
  'unins001',
  'update',
  'updater',
  'helper',
  'config',
  'settings',
  'bootstrap',
  'unitycrashhandler64',
  'unitycrashhandler32',
  'crashhandler',
  'crashreport',
  'crashreportclient',
  'installermessage',
  'crashpad_handler',
  'dxsetup',
  'vcredist_x64',
  'vcredist_x86',
  'dotnet',
  'java',
  'javaw',
  'python',
  'pythonw',
  'msiexec',
  'steamerrorreporter',
  'epicwebhelper',
  'easyanticheat',
  'easyanticheat_eos',
  'beservice',
  'battleye',
  'start_protected_game'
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
  /**
   * Executable names (no extension) this game can run as. Names still work
   * when Windows hides a process path, which is what happens to anything
   * started elevated — exactly how most repacks and many games launch.
   */
  names: string[]
}

interface RunningProcess {
  /** Lower-case executable name without the extension. */
  name: string
  /** Lower-case full path, or null when Windows won't reveal it. */
  path: string | null
}

/** The fields playtime needs from a library entry. */
export interface PlaytimeGame {
  id: string
  source?: string
  storeId?: string
  exePath?: string
  installPath?: string
  installed?: boolean
  /** Shown in the Discord presence. */
  name?: string
  /** Public art URL, when the entry has one. */
  imageUrl?: string
  /** Store page, used to recover a Steam app id for the card art. */
  storeUrl?: string
  /** Which Discord card image this entry prefers. */
  discordArt?: 'auto' | 'custom'
  /** Content type: tools, servers and soundtracks never count as "playing". */
  kind?: 'game' | 'demo' | 'tool' | 'server' | 'soundtrack' | 'other'
}

interface PlaySession {
  key: string
  game: PlaytimeGame
  /** A game Harbor launched outranks one the background watcher found. */
  origin: 'launch' | 'ambient'
  matchers: Matchers
  /** Last moment already credited to the game. */
  lastTick: number
  startedAt: number
  seen: boolean
  misses: number
}

interface AmbientEntry {
  game: PlaytimeGame
  matchers: Matchers
  /** What the matchers were built from, so unchanged games aren't re-scanned. */
  signature: string
}

export interface PlaytimeInfo {
  /** Total seconds played, Harbor's own time merged with the client's counter. */
  total: number
  lastPlayedAt?: number
  /** Launcher that supplied the number when it beats Harbor's own count. */
  source?: string
}

const sessions = new Map<string, PlaySession>()
/** Called whenever the game being played changes, for Discord Rich Presence. */
let activityListener: ((active: { game: PlaytimeGame; startedAt: number } | null) => void) | null =
  null
const pendingAmbient = new Map<string, number>()
const ambientEntries: AmbientEntry[] = []
let cache: PlaytimeFile | null = null
let pollTimer: NodeJS.Timeout | null = null
let writeTimer: NodeJS.Timeout | null = null
let polling = false
let watching = false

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
  for (const [key, saved] of Object.entries(cache.games)) {
    const legacy = saved as PlaytimeRecord & { steam?: number }
    if (typeof legacy.steam === 'number' && !(legacy.client ?? 0)) {
      legacy.client = legacy.steam
      legacy.clientLabel = 'Steam'
    }
    delete legacy.steam
    // Drop rows that never recorded anything, e.g. an app the store listed
    // with zero playtime.
    if (
      !saved ||
      ((saved.tracked ?? 0) <= 0 && !saved.client && !saved.lastPlayed && !saved.sessions)
    ) {
      delete cache.games[key]
    }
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
  const hasTime = Number.isFinite(seconds) && seconds > 0
  const existing = stats().games[key]
  if (!existing && !hasTime && !lastPlayedAt) return
  const saved = existing ?? record(key)
  let changed = false
  if (hasTime) {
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

function matchersFor(game: PlaytimeGame): Matchers {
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

  const addName = (name?: string): void => {
    if (!name) return
    const clean = name.toLowerCase().replace(/\.exe$/, '')
    if (clean.length < 3 || GENERIC_PROCESS_NAMES.has(clean)) return
    names.add(clean)
  }

  if (game.exePath) {
    const folder = dirname(game.exePath)
    addName(basename(game.exePath, extname(game.exePath)))
    addDir(folder)
    // A hand-added shortcut often points at one executable of a multi-mode
    // game (single-player, multiplayer, zombies). Learn its siblings too.
    for (const name of exeNamesIn(folder)) addName(name)
  }
  if (game.installPath) {
    addDir(game.installPath)
    // Store entries have no recorded executable, so learn the names that live
    // in the install folder. This is what lets an elevated Steam or Epic game
    // still be recognised when Windows hides its path.
    for (const name of exeNamesIn(game.installPath)) addName(name)
  }

  return { dirs: [...dirs], names: [...names] }
}

/**
 * Executable names in a game folder, two levels deep and capped, so a big
 * install can't stall a launch. Shallow folders are visited first, which is
 * where a game's own executable almost always lives.
 */
function exeNamesIn(root: string): string[] {
  const names = new Set<string>()
  let visited = 0

  const walk = (dir: string, depth: number): void => {
    if (names.size >= 40 || visited >= 800) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    // Files before folders: the executable is usually at the top of the tree.
    for (const entry of entries) {
      if (names.size >= 40 || visited >= 800) return
      if (!entry.isFile()) continue
      visited += 1
      if (!entry.name.toLowerCase().endsWith('.exe')) continue
      const name = entry.name.slice(0, -4)
      if (name.length >= 3 && !GENERIC_PROCESS_NAMES.has(name.toLowerCase())) {
        names.add(name.toLowerCase())
      }
    }
    if (depth >= 2) return
    for (const entry of entries) {
      if (entry.isDirectory()) walk(join(dir, entry.name), depth + 1)
    }
  }

  walk(root, 0)
  return [...names]
}

function powershellPath(): string {
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  const full = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return fs.existsSync(full) ? full : 'powershell.exe'
}

/**
 * Every running process as `name|path`. The name is always visible, while the
 * path is blank for anything running above the user's integrity level (games
 * started with "Run as administrator", anti-cheat services, system processes).
 */
function listProcesses(): Promise<RunningProcess[]> {
  const script =
    'Get-Process -ErrorAction SilentlyContinue | ForEach-Object { ' +
    '$p = ""; try { $p = $_.Path } catch { }; "{0}|{1}" -f $_.ProcessName, $p }'
  return new Promise((resolve) => {
    execFile(
      powershellPath(),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout) {
          resolve([])
          return
        }
        const processes: RunningProcess[] = []
        for (const line of stdout.split(/\r?\n/)) {
          const separator = line.indexOf('|')
          if (separator <= 0) continue
          const name = line.slice(0, separator).trim().toLowerCase()
          if (!name) continue
          const raw = line.slice(separator + 1).trim()
          processes.push({ name, path: raw ? normalizePath(raw) : null })
        }
        resolve(processes)
      }
    )
  })
}

function matchesGame(matchers: Matchers, processes: RunningProcess[]): boolean {
  for (const process of processes) {
    if (LAUNCHER_PROCESSES.has(process.name)) continue
    if (
      process.path &&
      matchers.dirs.some((dir) => (process.path as string).startsWith(`${dir}\\`))
    ) {
      return true
    }
    if (matchers.names.includes(process.name)) return true
  }
  return false
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('games:changed')
  }
}

function schedulePoll(): void {
  if (!watching) return
  if (pollTimer) clearTimeout(pollTimer)
  // While something is running, watch it closely; otherwise look for games
  // started outside Harbor every few seconds.
  const delay = sessions.size > 0 ? POLL_MS : IDLE_POLL_MS
  pollTimer = setTimeout(() => {
    void poll().finally(schedulePoll)
  }, delay)
  // Timers must not keep the app alive on their own.
  pollTimer.unref?.()
}

/** Starts the background watcher (idempotent). */
export function startPlaytimeWatcher(): void {
  if (watching) return
  watching = true
  schedulePoll()
}

/**
 * Hands the current library to the watcher. Called whenever the game list is
 * read, so newly installed or scanned titles are picked up without a restart.
 * Entries whose paths didn't change keep their cached matchers.
 */
export function registerAmbientGames(games: PlaytimeGame[]): void {
  const previous = new Map(ambientEntries.map((entry) => [playtimeKey(entry.game), entry]))
  ambientEntries.length = 0

  for (const game of games) {
    if (game.installed === false) continue
    if (!game.exePath && !game.installPath) continue
    // Live-wallpaper apps, dedicated servers and soundtracks sit in the
    // background all day; only a real launch should count them as playing.
    if (game.kind === 'tool' || game.kind === 'server' || game.kind === 'soundtrack') {
      continue
    }
    const key = playtimeKey(game)
    const signature = `${game.exePath ?? ''}|${game.installPath ?? ''}`
    const existing = previous.get(key)
    ambientEntries.push(
      existing && existing.signature === signature
        ? existing
        : { game, matchers: matchersFor(game), signature }
    )
  }
}

async function poll(): Promise<void> {
  if (polling) return
  polling = true
  try {
    const processes = await listProcesses()
    const now = Date.now()
    let changed = false

    for (const session of [...sessions.values()]) {
      const saved = record(session.key)
      if (matchesGame(session.matchers, processes)) {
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
          broadcast()
          emitActivity()
        }
        continue
      }

      // The game never produced a process we could see: stop watching it, but
      // keep the launch time so "last played" stays honest.
      if (now - session.startedAt > START_GRACE_MS) {
        sessions.delete(session.key)
        emitActivity()
      }
    }

    // Games started outside Harbor: a match has to survive one poll before it
    // counts, so a short-lived helper process can't open a session.
    const matched = new Set<string>()
    for (const entry of ambientEntries) {
      const key = playtimeKey(entry.game)
      if (sessions.has(key)) continue
      if (!matchesGame(entry.matchers, processes)) continue
      matched.add(key)
      const firstSeen = pendingAmbient.get(key)
      if (firstSeen === undefined) {
        pendingAmbient.set(key, now)
        continue
      }
      if (now - firstSeen < AMBIENT_CONFIRM_MS) continue
      pendingAmbient.delete(key)
      startSession(entry.game, {
        since: firstSeen,
        matchers: entry.matchers,
        origin: 'ambient'
      })
      changed = true
    }
    for (const key of [...pendingAmbient.keys()]) {
      if (!matched.has(key)) pendingAmbient.delete(key)
    }

    if (changed) persistSoon()
  } finally {
    polling = false
  }
}

function startSession(
  game: PlaytimeGame,
  options: { since?: number; matchers?: Matchers; origin?: 'launch' | 'ambient' } = {}
): void {
  const key = playtimeKey(game)
  if (sessions.has(key)) return
  const now = Date.now()
  const startedAt = options.since && options.since <= now ? options.since : now
  const saved = record(key)
  saved.lastPlayed = now
  saved.sessions = (saved.sessions ?? 0) + 1

  sessions.set(key, {
    key,
    game,
    origin: options.origin ?? 'launch',
    matchers: options.matchers ?? matchersFor(game),
    lastTick: startedAt,
    startedAt,
    seen: false,
    misses: 0
  })

  persistSoon()
  schedulePoll()
  emitActivity()
}

/** Starts counting time for a game Harbor just launched. */
export function startPlaySession(game: PlaytimeGame): void {
  startSession(game)
}

/** True while any game is being tracked, used to leave its card alone. */
export function hasActivePlaySession(): boolean {
  return sessions.size > 0
}

/**
 * Subscribes to "what is being played right now". The listener is called when
 * a session opens or closes, with the most recently started game (or null).
 */
export function onPlayActivityChange(
  listener: (active: { game: PlaytimeGame; startedAt: number } | null) => void
): void {
  activityListener = listener
  emitActivity()
}

function emitActivity(): void {
  if (!activityListener) return
  // A game you launched from Harbor always wins over one the background
  // watcher noticed, so an always-open tool can't steal the card.
  let best: PlaySession | null = null
  for (const session of sessions.values()) {
    if (!best) {
      best = session
      continue
    }
    const bestIsLaunch = best.origin === 'launch'
    const nextIsLaunch = session.origin === 'launch'
    if (nextIsLaunch !== bestIsLaunch) {
      if (nextIsLaunch) best = session
      continue
    }
    if (session.startedAt >= best.startedAt) best = session
  }
  activityListener(best ? { game: best.game, startedAt: best.startedAt } : null)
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
  emitActivity()
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
  if (writeTimer) {
    clearTimeout(writeTimer)
    writeTimer = null
  }
  persistNow()
}
