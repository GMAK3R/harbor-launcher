import type {
  QbConnectionSettings,
  QbSnapshot,
  QbTestResult,
  Torrent
} from '../shared/types'

function normalizeBaseUrl(raw: string): string {
  let value = raw.trim().replace(/\/+$/, '')
  if (!value) throw new Error('The qBittorrent Web UI URL is empty.')
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  return value
}

function readSetCookies(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] }
  if (typeof withGetSetCookie.getSetCookie === 'function') {
    return withGetSetCookie.getSetCookie()
  }
  const raw = headers.get('set-cookie')
  return raw ? raw.split(/,(?=[^;,]+=)/) : []
}

class QbClient {
  private baseUrl: string
  private cookie: string | null = null
  private loggedIn = false

  constructor(private settings: QbConnectionSettings) {
    this.baseUrl = normalizeBaseUrl(settings.url)
  }

  private async login(): Promise<void> {
    const body = new URLSearchParams({
      username: this.settings.username,
      password: this.settings.password
    })

    let response: Response
    try {
      response = await fetch(`${this.baseUrl}/api/v2/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: this.baseUrl
        },
        body: body.toString(),
        signal: AbortSignal.timeout(6000)
      })
    } catch {
      throw new Error('Could not reach qBittorrent — is the Web UI enabled and running?')
    }

    const text = (await response.text()).trim()
    if (response.status === 403) {
      throw new Error('qBittorrent refused the login (the IP may be temporarily banned).')
    }

    // qBittorrent 5.x names the session cookie QBT_SID_<port> instead of SID.
    // Keep every cookie qB hands out so login works across versions.
    const cookies = readSetCookies(response.headers)
      .map((cookie) => cookie.split(';')[0].trim())
      .filter((cookie) => cookie.includes('='))

    // qBittorrent <= 5.2 replies 200 "Ok."; 5.3+ replies 204 No Content.
    // Both set a session cookie on success.
    if (!response.ok || (text !== 'Ok.' && cookies.length === 0)) {
      throw new Error('qBittorrent login failed — check the username and password.')
    }

    this.cookie = cookies.length > 0 ? cookies.join('; ') : null
    this.loggedIn = true
  }

  private async ensureLogin(): Promise<void> {
    if (!this.loggedIn) await this.login()
  }

  private async request(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
    await this.ensureLogin()
    const headers = new Headers(init.headers)
    if (this.cookie) headers.set('Cookie', this.cookie)
    headers.set('Referer', this.baseUrl)

    let response: Response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(8000)
      })
    } catch {
      throw new Error('Could not reach qBittorrent.')
    }

    if (response.status === 403 && !retried) {
      this.loggedIn = false
      this.cookie = null
      return this.request(path, init, true)
    }
    if (!response.ok) {
      throw new Error(`qBittorrent request failed (HTTP ${response.status}).`)
    }
    return response
  }

  async version(): Promise<string> {
    const response = await this.request('/api/v2/app/version')
    return (await response.text()).trim()
  }

  async torrents(): Promise<Torrent[]> {
    const response = await this.request('/api/v2/torrents/info')
    const data = (await response.json()) as Array<Record<string, unknown>>
    return data.map((torrent) => ({
      hash: String(torrent.hash ?? ''),
      name: String(torrent.name ?? ''),
      size: Number(torrent.size ?? 0),
      progress: Number(torrent.progress ?? 0),
      dlspeed: Number(torrent.dlspeed ?? 0),
      upspeed: Number(torrent.upspeed ?? 0),
      eta: Number(torrent.eta ?? 0),
      state: String(torrent.state ?? 'unknown'),
      savePath: String(torrent.save_path ?? ''),
      addedOn: Number(torrent.added_on ?? 0),
      ratio: Number(torrent.ratio ?? 0)
    }))
  }

  async transferInfo(): Promise<{ dlSpeed: number; upSpeed: number }> {
    const response = await this.request('/api/v2/transfer/info')
    const data = (await response.json()) as { dl_info_speed?: number; up_info_speed?: number }
    return {
      dlSpeed: Number(data.dl_info_speed ?? 0),
      upSpeed: Number(data.up_info_speed ?? 0)
    }
  }

  async add(urls: string[]): Promise<void> {
    const body = new URLSearchParams({ urls: urls.join('\n') })
    const response = await this.request('/api/v2/torrents/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    })
    const text = (await response.text()).trim()
    if (text && !text.startsWith('Ok')) {
      throw new Error(`qBittorrent did not accept the link: ${text}`)
    }
  }

  private async actionRequest(paths: string[], body: URLSearchParams, retried = false): Promise<void> {
    await this.ensureLogin()
    let lastStatus = 0

    for (const path of paths) {
      let response: Response
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: this.baseUrl
        }
        if (this.cookie) headers.Cookie = this.cookie
        response = await fetch(`${this.baseUrl}${path}`, {
          method: 'POST',
          headers,
          body: body.toString(),
          signal: AbortSignal.timeout(8000)
        })
      } catch {
        throw new Error('Could not reach qBittorrent.')
      }

      if (response.status === 403 && !retried) {
        this.loggedIn = false
        this.cookie = null
        return this.actionRequest(paths, body, true)
      }
      if (response.ok) return

      lastStatus = response.status
      if (response.status !== 404) {
        throw new Error(`qBittorrent request failed (HTTP ${response.status}).`)
      }
    }

    throw new Error(`qBittorrent request failed (HTTP ${lastStatus}).`)
  }

  async pause(hash: string): Promise<void> {
    await this.actionRequest(
      ['/api/v2/torrents/stop', '/api/v2/torrents/pause'],
      new URLSearchParams({ hashes: hash })
    )
  }

  async resume(hash: string): Promise<void> {
    await this.actionRequest(
      ['/api/v2/torrents/start', '/api/v2/torrents/resume'],
      new URLSearchParams({ hashes: hash })
    )
  }

  async remove(hash: string, deleteFiles: boolean): Promise<void> {
    await this.request('/api/v2/torrents/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ hashes: hash, deleteFiles: String(deleteFiles) }).toString()
    })
  }
}

let cached: { key: string; client: QbClient } | null = null

function getClient(settings: QbConnectionSettings): QbClient {
  const key = JSON.stringify(settings)
  if (!cached || cached.key !== key) {
    cached = { key, client: new QbClient(settings) }
  }
  return cached.client
}

export async function getQbSnapshot(settings: QbConnectionSettings): Promise<QbSnapshot> {
  if (!settings.url.trim()) {
    return { configured: false, connected: false, torrents: [], dlSpeed: 0, upSpeed: 0 }
  }

  try {
    const client = getClient(settings)
    const version = await client.version()
    const [torrents, transfer] = await Promise.all([client.torrents(), client.transferInfo()])
    return {
      configured: true,
      connected: true,
      version,
      torrents,
      dlSpeed: transfer.dlSpeed,
      upSpeed: transfer.upSpeed
    }
  } catch (error) {
    return {
      configured: true,
      connected: false,
      error: error instanceof Error ? error.message : 'Unknown qBittorrent error.',
      torrents: [],
      dlSpeed: 0,
      upSpeed: 0
    }
  }
}

export async function testQbConnection(settings: QbConnectionSettings): Promise<QbTestResult> {
  try {
    const client = new QbClient(settings)
    const version = await client.version()
    return { ok: true, version }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unknown error.' }
  }
}

export async function addTorrents(settings: QbConnectionSettings, urls: string[]): Promise<void> {
  await getClient(settings).add(urls)
}

export async function pauseTorrent(settings: QbConnectionSettings, hash: string): Promise<void> {
  await getClient(settings).pause(hash)
}

export async function resumeTorrent(settings: QbConnectionSettings, hash: string): Promise<void> {
  await getClient(settings).resume(hash)
}

export async function removeTorrent(
  settings: QbConnectionSettings,
  hash: string,
  deleteFiles: boolean
): Promise<void> {
  await getClient(settings).remove(hash, deleteFiles)
}
