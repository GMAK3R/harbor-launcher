import { createServer, type Server } from 'http'
import { createReadStream, existsSync, statSync } from 'fs'
import { extname } from 'path'
import { randomUUID } from 'crypto'

const files = new Map<string, string>()
let server: Server | null = null
let port = 0

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp'
}

function serveFile(
  filePath: string,
  request: import('http').IncomingMessage,
  response: import('http').ServerResponse
): void {
  let stats
  try {
    stats = statSync(filePath)
  } catch {
    response.writeHead(404)
    response.end('Not found')
    return
  }
  if (!stats.isFile()) {
    response.writeHead(404)
    response.end('Not found')
    return
  }

  const mime = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  const headers: Record<string, string | number> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  }

  const range = request.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match) {
      let start = match[1] ? Number(match[1]) : 0
      let end = match[2] ? Number(match[2]) : stats.size - 1
      if (!match[1] && match[2]) {
        start = Math.max(0, stats.size - Number(match[2]))
        end = stats.size - 1
      }
      if (start >= stats.size || start > end) {
        response.writeHead(416, { 'Content-Range': `bytes */${stats.size}` })
        response.end()
        return
      }
      end = Math.min(end, stats.size - 1)
      response.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${stats.size}`,
        'Content-Length': end - start + 1
      })
      if (request.method === 'HEAD') {
        response.end()
        return
      }
      createReadStream(filePath, { start, end }).pipe(response)
      return
    }
  }

  response.writeHead(200, { ...headers, 'Content-Length': stats.size })
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  createReadStream(filePath).pipe(response)
}

export async function startMediaServer(): Promise<void> {
  if (server) return
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const token = url.pathname.startsWith('/media/') ? url.pathname.slice('/media/'.length) : ''
    const filePath = token ? files.get(token) : undefined
    if (!filePath || !existsSync(filePath)) {
      response.writeHead(404)
      response.end('Not found')
      return
    }
    serveFile(filePath, request, response)
  })

  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', () => {
      const address = server!.address()
      if (address && typeof address === 'object') port = address.port
      resolve()
    })
  })
}

export function registerMediaFile(filePath: string): string | null {
  if (!port || !filePath || !existsSync(filePath)) return null
  const token = randomUUID()
  files.set(token, filePath)
  return `http://127.0.0.1:${port}/media/${token}`
}
