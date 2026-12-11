import { app, BrowserWindow, dialog, session, type SaveDialogOptions } from 'electron'
import { basename, dirname, join } from 'path'
import { getActiveSiteFdmRouting, isEmbeddedBrowserContents } from './browser'
import { addFdmDownloads, getFdmPath } from './fdm'
import { trackDirectDownload } from './direct-downloads'

let lastDownloadDirectory: string | null = null

function notify(message: string): void {
  BrowserWindow.getAllWindows()[0]?.webContents.send('app:notify', message)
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
    const filename = basename(item.getFilename() || url.split('/').pop() || 'download')
    const canRoute =
      /^(https?|ftp):\/\//i.test(url) &&
      getActiveSiteFdmRouting() &&
      Boolean(getFdmPath())

    if (!canRoute) {
      const parent = BrowserWindow.getAllWindows()[0]
      const options: SaveDialogOptions = {
        title: 'Save download',
        defaultPath: join(lastDownloadDirectory ?? app.getPath('downloads'), filename),
        buttonLabel: 'Save'
      }

      let target: string | undefined
      try {
        target = parent
          ? dialog.showSaveDialogSync(parent, options)
          : dialog.showSaveDialogSync(options)
      } catch (error) {
        notify(
          `Could not open the save dialog: ${error instanceof Error ? error.message : 'unknown error'}`
        )
        item.cancel()
        return
      }

      if (!target) {
        item.cancel()
        return
      }

      lastDownloadDirectory = dirname(target)
      item.setSavePath(target)
      trackDirectDownload(item)
      item.once('done', (_event, state) => {
        if (state === 'completed') notify(`Saved ${basename(target)}.`)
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
      .then(() => notify(`Sent to Free Download Manager: ${filename}`))
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Unknown error'
        notify(`Could not send download to FDM: ${message}`)
      })
  })
}
