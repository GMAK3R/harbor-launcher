import { BrowserWindow, dialog, net } from 'electron'
import fs from 'fs'
import { basename, extname } from 'path'

/**
 * Custom Discord card images.
 *
 * Discord can only load images from a public URL, so a file picked from disk is
 * uploaded once to a keyless public host and its URL is saved in Settings. The
 * upload only happens when the user explicitly picks a file.
 *
 * Several hosts are tried in order, because these free services go down: the
 * first one that answers with a URL wins.
 */

const MAX_BYTES = 16 * 1024 * 1024
const ALLOWED = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'])

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif'
}

const USER_AGENT = 'Harbor launcher (custom Discord card image)'

interface UploadTarget {
  name: string
  url: string
  /** Form field that carries the file. */
  field: string
  /** Extra form fields sent before the file. */
  extra?: Record<string, string>
  /** Extracts the hosted URL from the response body. */
  parse: (body: string) => string | undefined
}

function plainUrl(body: string): string | undefined {
  const text = body.trim()
  return /^https:\/\/\S+$/.test(text) ? text : undefined
}

function jsonFileUrl(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { files?: Array<{ url?: string }>; success?: boolean }
    const url = parsed.files?.[0]?.url
    return typeof url === 'string' && /^https:\/\//.test(url) ? url : undefined
  } catch {
    return undefined
  }
}

const TARGETS: UploadTarget[] = [
  {
    name: 'catbox',
    url: 'https://catbox.moe/user/api.php',
    field: 'fileToUpload',
    extra: { reqtype: 'fileupload' },
    parse: plainUrl
  },
  {
    name: 'pomf2',
    url: 'https://pomf2.lain.la/upload.php',
    field: 'files[]',
    parse: jsonFileUrl
  },
  {
    name: 'qu.ax',
    url: 'https://qu.ax/upload.php',
    field: 'files[]',
    parse: jsonFileUrl
  }
]

function buildBody(
  target: UploadTarget,
  buffer: Buffer,
  filename: string,
  mime: string
): { body: Buffer; contentType: string } {
  const boundary = `----harbor${Date.now().toString(16)}${Math.random()
    .toString(16)
    .slice(2, 8)}`
  const parts: Buffer[] = []

  for (const [key, value] of Object.entries(target.extra ?? {})) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8'
      )
    )
  }

  parts.push(
    Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${target.field}"; filename="${filename}"\r\n` +
        `Content-Type: ${mime}\r\n\r\n`,
      'utf8'
    ),
    buffer,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  )

  return {
    body: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`
  }
}

/** Uploads an image and returns the first host that gives back a URL. */
export async function uploadCustomArt(
  buffer: Buffer,
  filename: string,
  mime: string
): Promise<string | undefined> {
  for (const target of TARGETS) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    try {
      const { body, contentType } = buildBody(target, buffer, filename, mime)
      const response = await net.fetch(target.url, {
        method: 'POST',
        headers: { 'Content-Type': contentType, 'User-Agent': USER_AGENT },
        body: new Uint8Array(body),
        signal: controller.signal
      })
      if (!response.ok) continue
      const url = target.parse(await response.text())
      if (url) return url
    } catch {
      // Try the next host.
    } finally {
      clearTimeout(timer)
    }
  }
  return undefined
}

/**
 * Opens a picker for a custom card image and returns a hosted URL. Animated
 * GIF/WebP files keep animating because the URL is used as-is.
 */
export async function chooseCustomArt(win: BrowserWindow | null): Promise<string | null> {
  const options = {
    title: 'Choose a custom Discord card image',
    properties: ['openFile' as const],
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'] },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  const file = result.filePaths?.[0]
  if (result.canceled || !file) return null

  const extension = extname(file).toLowerCase()
  if (!ALLOWED.has(extension)) {
    throw new Error('Pick a PNG, JPG, GIF, WebP, or AVIF image.')
  }

  let buffer: Buffer
  try {
    buffer = fs.readFileSync(file)
  } catch {
    throw new Error('That image could not be read.')
  }
  if (buffer.length === 0) throw new Error('That image is empty.')
  if (buffer.length > MAX_BYTES) throw new Error('That image is larger than 16 MB.')

  const url = await uploadCustomArt(
    buffer,
    basename(file).replace(/[^\w.-]/g, '_'),
    MIME[extension] ?? 'application/octet-stream'
  )
  if (!url) {
    throw new Error('Every upload host is unavailable right now. Paste a direct image URL instead.')
  }
  return url
}
