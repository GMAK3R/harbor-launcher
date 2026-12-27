import { randomUUID } from 'crypto'
import { connect, type Socket } from 'net'
import { join } from 'path'
import {
  customArtUrl,
  fitSquare,
  HARBOR_ICON,
  launcherArtUrl,
  steamCapsule
} from './art-url'
import type { PlaytimeGame } from './playtime'
import { DEFAULT_DISCORD_APP_ID } from '../shared/discord-apps'

/**
 * Discord Rich Presence over the local IPC socket.
 *
 * Discord exposes a named pipe (`discord-ipc-0` … `-9`) that any desktop app
 * can talk to: a handshake with the application's client id, then JSON frames.
 * Images can be external URLs, so the game's own box art is used as the large
 * image with Harbor's logo as the small badge — no uploaded assets required.
 */

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2
const OP_PING = 3
const OP_PONG = 4

/**
 * Which Discord application the socket connects as. This is the app id Discord
 * files the activity under: its name, its store entry and its icon (the one
 * beside your name in a voice channel) all follow from it. The default is
 * Minecraft, so the activity is Minecraft rather than Harbor's own app.
 * `discordClientId` in settings.json can still point it elsewhere. Images are
 * ordinary https URLs, so no uploaded assets are needed.
 */
const DEFAULT_CLIENT_ID = DEFAULT_DISCORD_APP_ID

/**
 * Title line of every card. The connection is Minecraft's application, but the
 * activity carries its own `name`, so the card presents itself as Harbor
 * Launcher while the app id underneath stays Minecraft's.
 */
const CARD_NAME = 'Harbor Launcher'

/** Second line of the idle card, kept in step with the sidebar. */
const BROWSING: Record<string, string> = {
  sites: 'Browsing Sites',
  library: 'Browsing Library',
  themes: 'Selecting Theme',
  downloads: 'Managing Downloads',
  settings: 'In Settings'
}

let browsing = BROWSING.library

/** Called when the user switches sidebar pages, so the idle card follows. */
export function setBrowsingLocation(tab: string): void {
  browsing = BROWSING[tab] ?? BROWSING.library
}
const REPO_URL = 'https://github.com/GMAK3R/harbor-launcher'

/** The two links Discord lets a card carry, both pointing at the project. */
const CARD_BUTTONS = [
  { label: 'GitHub', url: REPO_URL },
  { label: 'Releases', url: `${REPO_URL}/releases` }
]

const RECONNECT_MS = 15000
const CONNECT_TIMEOUT_MS = 2000
/** Discord closes with this code when the application id is not valid. */
const INVALID_CLIENT_ID = 4000

export interface DiscordActivity {
  type?: number
  /** Overrides the "Playing …" title line (the registered app name is used otherwise). */
  name?: string
  /** Up to two clickable links shown under the card. */
  buttons?: { label: string; url: string }[]
  details?: string
  /** Makes the details line clickable. */
  details_url?: string
  state?: string
  /** Makes the state line clickable. */
  state_url?: string
  timestamps?: { start?: number }
  assets?: {
    large_image?: string
    large_text?: string
    /** Makes the large image clickable. */
    large_url?: string
    small_image?: string
    small_text?: string
    /** Makes the small image clickable. */
    small_url?: string
  }
  instance?: boolean
}

export function encodeFrame(opcode: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  const frame = Buffer.alloc(8 + body.length)
  frame.writeUInt32LE(opcode, 0)
  frame.writeUInt32LE(body.length, 4)
  body.copy(frame, 8)
  return frame
}

/** Splits whatever arrived on the socket into whole frames. */
export function decodeFrames(buffer: Buffer): {
  frames: { opcode: number; payload: unknown }[]
  rest: Buffer
} {
  const frames: { opcode: number; payload: unknown }[] = []
  let offset = 0
  while (buffer.length - offset >= 8) {
    const opcode = buffer.readUInt32LE(offset)
    const length = buffer.readUInt32LE(offset + 4)
    if (buffer.length - offset - 8 < length) break
    const body = buffer.subarray(offset + 8, offset + 8 + length).toString('utf8')
    offset += 8 + length
    try {
      frames.push({ opcode, payload: JSON.parse(body) })
    } catch {
      // A frame we can't parse is skipped rather than breaking the socket.
    }
  }
  return { frames, rest: buffer.subarray(offset) }
}

/** Public box art for a game, fitted to Discord's square slot. */
export function artUrlFor(game: PlaytimeGame): string {
  // A user-supplied image or GIF takes over the card untouched, so animation
  // survives (the fit proxy would re-encode it as a still JPEG). Only games
  // set to "custom" use it; everything else keeps its own box art.
  const custom = customArtUrl()
  if (custom && game.discordArt === 'custom') return custom
  if (game.imageUrl && /^https?:\/\//i.test(game.imageUrl)) return fitSquare(game.imageUrl)
  if (game.source === 'steam' && game.storeId) {
    return fitSquare(steamCapsule(game.storeId))
  }
  // Hand-added entries often still carry a store link, which is enough to show
  // the right cover on the very first frame instead of the Harbor logo.
  const stored = game.storeUrl ? /\/app\/(\d+)/i.exec(game.storeUrl) : null
  if (stored) return fitSquare(steamCapsule(stored[1]))
  return HARBOR_ICON
}

export function activityFor(game: PlaytimeGame, startedAt?: number): DiscordActivity {
  const name = (game.name ?? 'A game').trim().slice(0, 120) || 'A game'
  return {
    type: 0,
    name: CARD_NAME,
    details: `Playing: ${name}`.slice(0, 128),
    // Every clickable part of the card points at the project.
    details_url: REPO_URL,
    timestamps: startedAt ? { start: Math.floor(startedAt / 1000) } : undefined,
    buttons: CARD_BUTTONS,
    assets: {
      large_image: artUrlFor(game),
      large_text: name.slice(0, 128),
      large_url: REPO_URL,
      small_image: HARBOR_ICON,
      small_text: 'Harbor',
      small_url: REPO_URL
    },
    instance: false
  }
}

/**
 * What the profile shows while Harbor is open but nothing is running: the
 * launcher as the large image, so a finished game switches straight back to it.
 */
export function idleActivity(): DiscordActivity {
  return {
    type: 0,
    name: CARD_NAME,
    // The sidebar line sits in the state slot — the field Discord re-renders
    // live as it changes.
    state: browsing,
    state_url: REPO_URL,
    buttons: CARD_BUTTONS,
    assets: {
      large_image: launcherArtUrl() || HARBOR_ICON,
      large_text: 'Harbor',
      large_url: REPO_URL
    },
    instance: false
  }
}

function defaultPipePaths(): string[] {
  if (process.platform === 'win32') {
    return Array.from({ length: 10 }, (_, index) => `\\\\?\\pipe\\discord-ipc-${index}`)
  }
  const base =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    '/tmp'
  return Array.from({ length: 10 }, (_, index) => join(base, `discord-ipc-${index}`))
}

export class DiscordPresence {
  private socket: Socket | null = null
  private ready = false
  private connecting = false
  private enabled = false
  private clientId = ''
  private activity: DiscordActivity | null = null
  private buffer: Buffer = Buffer.alloc(0)
  private retry: NodeJS.Timeout | null = null
  /** Set when Discord rejected the id, so we don't hammer it. */
  private rejected = false
  private readonly pipePaths?: string[]

  constructor(options: { pipePaths?: string[] } = {}) {
    this.pipePaths = options.pipePaths
  }

  configure(enabled: boolean, clientId: string): void {
    const id = clientId.trim() || DEFAULT_CLIENT_ID
    const idChanged = id !== this.clientId
    this.enabled = enabled
    this.clientId = id
    if (idChanged) this.rejected = false

    if (!enabled || !id) {
      this.clearActivity()
      this.disconnect()
      return
    }

    if (idChanged) {
      // Reconnect so the new application id is used.
      this.disconnect()
    }
    if (!this.socket) this.connect()
  }

  setActivity(activity: DiscordActivity | null): void {
    this.activity = activity
    this.flush()
    if (this.enabled && this.clientId && !this.socket) this.connect()
  }

  dispose(): void {
    this.clearActivity()
    this.disconnect()
    if (this.retry) {
      clearTimeout(this.retry)
      this.retry = null
    }
  }

  private clearActivity(): void {
    this.activity = null
    if (this.ready) this.send({ cmd: 'SET_ACTIVITY', args: { pid: process.pid } })
  }

  private flush(): void {
    if (!this.ready || !this.socket) return
    if (this.activity) {
      this.send({
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: this.activity },
        nonce: randomUUID()
      })
    } else {
      this.send({ cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: randomUUID() })
    }
  }

  private send(payload: unknown): void {
    if (!this.socket || this.socket.destroyed) return
    try {
      this.socket.write(encodeFrame(OP_FRAME, payload))
    } catch {
      // The socket is going away; the close handler reconnects.
    }
  }

  private connect(): void {
    if (!this.enabled || !this.clientId || this.connecting || this.socket || this.rejected) return
    this.connecting = true
    const paths = this.pipePaths ?? defaultPipePaths()

    const tryNext = (index: number): void => {
      if (index >= paths.length) {
        this.connecting = false
        this.scheduleRetry()
        return
      }
      if (!this.enabled || !this.clientId) {
        this.connecting = false
        return
      }

      const socket = connect({ path: paths[index] })
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        socket.destroy()
        tryNext(index + 1)
      }, CONNECT_TIMEOUT_MS)

      socket.once('error', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        socket.destroy()
        tryNext(index + 1)
      })

      socket.once('connect', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.attach(socket)
      })
    }

    tryNext(0)
  }

  private attach(socket: Socket): void {
    this.socket = socket
    this.connecting = false
    this.ready = false
    this.buffer = Buffer.alloc(0)

    socket.on('data', (chunk) => this.onData(chunk))
    socket.once('close', () => {
      this.socket = null
      this.ready = false
      if (!this.enabled || !this.clientId) return
      this.scheduleRetry()
    })
    socket.once('error', () => {
      // 'close' always follows; reconnection is handled there.
    })

    try {
      socket.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: this.clientId }))
    } catch {
      socket.destroy()
    }
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    const { frames, rest } = decodeFrames(this.buffer)
    this.buffer = rest

    for (const frame of frames) {
      if (frame.opcode === OP_PING) {
        this.socket?.write(encodeFrame(OP_PONG, frame.payload))
        continue
      }
      if (frame.opcode === OP_CLOSE) {
        this.socket?.destroy()
        continue
      }
      if (frame.opcode !== OP_FRAME) continue

      const payload = frame.payload as {
        evt?: string
        code?: number
        data?: { code?: number }
      }
      if (payload?.evt === 'READY') {
        this.ready = true
        this.flush()
        continue
      }
      // Discord reports a bad application id either as an ERROR event or as a
      // bare `{ code: 4000 }` frame before closing the pipe.
      const code = payload?.data?.code ?? payload?.code
      if (code === INVALID_CLIENT_ID) {
        this.rejected = true
        this.socket?.destroy()
      }
    }
  }

  private scheduleRetry(): void {
    if (!this.enabled || !this.clientId || this.rejected || this.retry) return
    this.retry = setTimeout(() => {
      this.retry = null
      this.connect()
    }, RECONNECT_MS)
    this.retry.unref?.()
  }

  private disconnect(): void {
    if (this.retry) {
      clearTimeout(this.retry)
      this.retry = null
    }
    const socket = this.socket
    this.socket = null
    this.ready = false
    if (socket && !socket.destroyed) {
      try {
        socket.end()
      } catch {
        socket.destroy()
      }
    }
  }
}

let presence: DiscordPresence | null = null

/** Applies the user's Discord settings; safe to call on every settings save. */
export function configureDiscordPresence(enabled: boolean, clientId: string): void {
  presence ??= new DiscordPresence()
  presence.configure(enabled, clientId)
}

/**
 * Mirrors what is being played. A running game takes over the card; quitting
 * it drops back to the idle Harbor card instead of leaving a blank profile.
 */
export function setDiscordGame(game: PlaytimeGame | null, startedAt?: number): void {
  if (!presence) return
  presence.setActivity(game ? activityFor(game, startedAt) : idleActivity())
}

/** Drops the presence and connection when the app quits. */
export function disposeDiscordPresence(): void {
  presence?.dispose()
  presence = null
}
