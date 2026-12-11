import { app, BrowserWindow, session } from 'electron'
import { existsSync } from 'fs'
import { basename, extname, join } from 'path'
import { getActiveSiteFdmRouting, isEmbeddedBrowserContents } from './browser'
import { addFdmDownloads, getFdmPath } from './fdm'

function uniqueDownloadPath(filename: string): string {
  const directory = app.getPath('downloads')
  const safeName = basename(filename) || 'download'
  let candidate = join(directory, safeName)
  if (!existsSync(candidate)) return candidate

  const extension = extname(safeName)
  const base = safeName.slice(0, safeName.length - extension.length)
  for (let index = 1; index < 1000; index += 1) {
    candidate = join(directory, `${base} (${index})${extension}`)
    if (!existsSync(candidate)) return candidate
  }
  return join(directory, `${base}-${Date.now()}${extension}`)
}

/**
 * Per-site direct-download hand-off. Only sites where the user enabled
 * "Route downloads through FDM" are intercepted; magnets never come through
 * here — they go to qBittorrent via the browser's magnet handler.
 */
export function setupDownloadRouting(): void {
  const recentlyRouted = new Map<string, number>()

  session.defaultSession.on('will-download', (event, item, webContents) => {
    if (!isEmbeddedBrowserContents(webContents)) return

    const url = item.getURL()
    const filename = item.getFilename() || url.split('/').pop() || 'download'
    const canRoute = /^(https?|ftp):\/\//i.test(url) && getActiveSiteFdmRouting() && Boolean(getFdmPath())

    if (!canRoute) {
      // Per-site routing is off (or FDM is unavailable): keep Chromium's download
      // and save it to the user's Downloads folder with a non-colliding name.
      item.setSavePath(uniqueDownloadPath(filename))
      item.once('done', (_event, state) => {
        if (state === 'completed') {
          BrowserWindow.getAllWindows()[0]?.webContents.send(
            'app:notify',
            `Saved ${filename} to Downloads.`
          )
        }
      })
      return
    }

    event.preventDefault()

    const now = Date.now()
    for (const [recentUrl, at] of recentlyRouted) {
      if (now - at > 5000) recentlyRouted.delete(recentUrl)
    }
    if ((recentlyRouted.get(url) ?? 0) > now - 5000) return
    recentlyRouted.set(url, now)

    void addFdmDownloads([url])
      .then(() => {
        BrowserWindow.getAllWindows()[0]?.webContents.send(
          'app:notify',
          `Sent to Free Download Manager: ${filename}`
        )
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Unknown error'
        BrowserWindow.getAllWindows()[0]?.webContents.send(
          'app:notify',
          `Could not send download to FDM: ${message}`
        )
      })
  })
}
