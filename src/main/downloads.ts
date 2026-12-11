import { session, type BrowserWindow } from 'electron'
import { getSettings } from './store'
import { addFdmDownloads, getFdmPath } from './fdm'

/**
 * Direct downloads started by embedded sites are cancelled in Chromium and
 * handed to Free Download Manager. Magnet links never reach this hook — they
 * are already intercepted and sent to qBittorrent by the browser view.
 */
export function setupDownloadRouting(getWindow: () => BrowserWindow | null): void {
  const recentlyRouted = new Map<string, number>()

  session.defaultSession.on('will-download', (event, item) => {
    const settings = getSettings()
    if (!settings.fdmRouteDownloads) return
    if (!getFdmPath()) return

    const url = item.getURL()
    if (!/^(https?|ftp):\/\//i.test(url)) return

    const filename = item.getFilename() || url.split('/').pop() || 'download'
    event.preventDefault()

    const now = Date.now()
    for (const [recentUrl, at] of recentlyRouted) {
      if (now - at > 5000) recentlyRouted.delete(recentUrl)
    }
    if ((recentlyRouted.get(url) ?? 0) > now - 5000) return
    recentlyRouted.set(url, now)

    void addFdmDownloads([url])
      .then(() => {
        getWindow()?.webContents.send('app:notify', `Sent to Free Download Manager: ${filename}`)
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Unknown error'
        getWindow()?.webContents.send('app:notify', `Could not send download to FDM: ${message}`)
      })
  })
}
