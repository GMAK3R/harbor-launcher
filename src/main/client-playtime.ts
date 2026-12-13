import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { playtimeKey, setClientPlaytime } from './playtime'
import { querySqlite } from './sqlite'
import type { StoredGame } from './store'

/**
 * Playtime that the game's own launcher already keeps on this PC.
 *
 * Steam is handled by the store scan (Web API plus `localconfig.vdf`); this
 * module covers the other clients whose numbers live in a local file:
 *
 *  - GOG Galaxy writes `GameTimes` / `LastPlayedDates` into `galaxy-2.0.db`,
 *    including time for linked stores Galaxy tracks itself.
 *  - Prism, PolyMC, and MultiMC record `totalTimePlayed` (seconds) in each
 *    instance's `instance.cfg`.
 *
 * Epic, Xbox, EA, Ubisoft, and Battle.net keep playtime on their servers and
 * expose no local copy, so those titles fall back to Harbor's own tracking.
 */

interface ClientTime {
  seconds: number
  lastPlayed?: number
}

function parseTimestamp(value: string | null): number | undefined {
  if (!value) return undefined
  const text = value.trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) {
    const numeric = Number(text)
    if (!Number.isFinite(numeric) || numeric <= 0) return undefined
    // Galaxy has used both seconds and milliseconds over the years.
    return numeric > 1e12 ? numeric : numeric * 1000
  }
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function gogDatabasePaths(): string[] {
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  const local = process.env.LOCALAPPDATA
  return [
    join(programData, 'GOG.com', 'Galaxy', 'storage', 'galaxy-2.0.db'),
    local ? join(local, 'GOG.com', 'Galaxy', 'storage', 'galaxy-2.0.db') : null
  ].filter((path): path is string => Boolean(path))
}

/** Release ids Galaxy stores are `<source>_<id>`, e.g. `gog_1971477531`. */
function gogLibraryId(releaseKey: string): string | null {
  const match = /^gog_(\d+)$/i.exec(releaseKey.trim())
  return match ? `gog:${match[1]}` : null
}

async function readGogPlaytime(): Promise<Map<string, ClientTime>> {
  const result = new Map<string, ClientTime>()
  const db = gogDatabasePaths().find((path) => existsSync(path))
  if (!db) return result

  // Galaxy keeps the database open, so read a snapshot instead.
  let rows: (string | null)[][]
  try {
    rows = await querySqlite(
      db,
      'SELECT gameReleaseKey, minutesInGame, NULL AS lastPlayedDate FROM GameTimes ' +
        'UNION ALL ' +
        'SELECT gameReleaseKey, NULL AS minutesInGame, lastPlayedDate FROM LastPlayedDates',
      { snapshot: true }
    )
  } catch {
    // An older or newer schema: playtime simply stays unset.
    return result
  }

  for (const [releaseKey, minutes, lastPlayed] of rows) {
    if (!releaseKey) continue
    const id = gogLibraryId(releaseKey)
    if (!id) continue
    const previous = result.get(id) ?? { seconds: 0 }
    const minutesValue = minutes === null ? 0 : Number(minutes)
    result.set(id, {
      seconds: Math.max(previous.seconds, Number.isFinite(minutesValue) ? minutesValue * 60 : 0),
      lastPlayed:
        Math.max(previous.lastPlayed ?? 0, parseTimestamp(lastPlayed) ?? 0) || undefined
    })
  }
  return result
}

/**
 * MultiMC-family launchers keep their own counter in the instance config:
 * `totalTimePlayed` in seconds and `lastLaunchTime` in milliseconds.
 */
function readMinecraftPlaytime(game: StoredGame): ClientTime | null {
  if (!game.installPath) return null
  const config = join(game.installPath, 'instance.cfg')
  if (!existsSync(config)) return null
  let text: string
  try {
    text = readFileSync(config, 'utf8')
  } catch {
    return null
  }
  const total = /^\s*totalTimePlayed\s*=\s*(\d+)\s*$/im.exec(text)
  if (!total) return null
  const seconds = Number(total[1])
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  const last = /^\s*lastLaunchTime\s*=\s*(\d+)\s*$/im.exec(text)
  const lastPlayed = last ? Number(last[1]) : undefined
  return {
    seconds,
    lastPlayed: Number.isFinite(lastPlayed) && (lastPlayed as number) > 0 ? lastPlayed : undefined
  }
}

const MINECRAFT_LAUNCHERS = /^(prism|polymc|multimc):/i

/**
 * Copies each client's own playtime into Harbor's statistics. Values only ever
 * grow, so a launcher that truncates its file can't erase history.
 */
export async function importLauncherPlaytime(games: StoredGame[]): Promise<void> {
  const gog = await readGogPlaytime()

  for (const game of games) {
    if (game.source !== 'launcher' || !game.storeId) continue

    if (game.storeId.toLowerCase().startsWith('gog:')) {
      const entry = gog.get(game.storeId.toLowerCase())
      if (entry?.seconds) {
        setClientPlaytime(playtimeKey(game), entry.seconds, 'GOG Galaxy', entry.lastPlayed)
      }
      continue
    }

    if (MINECRAFT_LAUNCHERS.test(game.storeId)) {
      const local = readMinecraftPlaytime(game)
      if (local) {
        setClientPlaytime(
          playtimeKey(game),
          local.seconds,
          game.store?.trim() || 'Minecraft launcher',
          local.lastPlayed
        )
      }
    }
  }
}
