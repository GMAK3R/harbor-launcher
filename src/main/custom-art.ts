import { BrowserWindow, dialog, net } from 'electron'
import fs from 'fs'
import { basename, extname } from 'path'

/**
 * Custom Discord card images.
 *
 * Discord can only load images from a public URL, so a file picked from disk is
 * uploaded once to a keyless public host and its URL is saved in Settings. The
 * upload only happens when the user explicitly picks a file.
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

export async function uploadCustomArt(
  buffer: Buffer,
  filename: string,
  mime: string
): Promise<string | undefined> {
  const boundary = `----harbor${Date.now().toString(16)}`
  const head = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="reqtype"\r\n\r\nfileupload\r\n' +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="fileToUpload"; filename="${filename}"\r\n` +
      `Content-Type: ${mime}\r\n\r\n`,
    'utf8'
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)

  try {
    const response = await net.fetch('https://catbox.moe/user/api.php', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: Buffer.concat([head, buffer, tail]),
      signal: controller.signal
    })
    if (!response.ok) return undefined
    const text = (await response.text()).trim()
    return /^https:\/\/\S+$/.test(text) ? text : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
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
  if (!url) throw new Error('The image could not be uploaded. Paste a direct URL instead.')
  return url
}
