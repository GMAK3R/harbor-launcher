import { app, BrowserWindow, Menu, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc'
import { primeDiscordTheme } from './themes'
import { autoScanGameStores } from './store-scan'
import { closeBrowser, restoreBrowserSession, saveBrowserSession } from './browser'
import { setupAdBlocker } from './adblock'
import {
  flushPlaySessions,
  onPlayActivityChange,
  registerAmbientGames,
  startPlaytimeWatcher
} from './playtime'
import {
  artUrlFor,
  configureDiscordPresence,
  disposeDiscordPresence,
  setDiscordGame
} from './discord'
import { resolvePresenceArt } from './presence-art'
import { setCustomArt, setLauncherArt } from './art-url'
import { getSettings, readGames } from './store'
import { setupDownloadRouting } from './downloads'
import { startMediaServer } from './media'

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    // Wide, short default matching the captured window size.
    width: 1200,
    height: 680,
    minWidth: 900,
    minHeight: 480,
    show: false,
    backgroundColor: '#0b0f14',
    title: 'Harbor',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  win.on('ready-to-show', () => win.show())
  win.on('close', () => {
    // Keep the open site tabs for the next launch, then tear the views down.
    saveBrowserSession()
    closeBrowser(true)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark'
  Menu.setApplicationMenu(null)
  await startMediaServer().catch((error) =>
    console.error('Harbor media server could not start:', error)
  )
  registerIpcHandlers()
  // Watch the installed library so games started from Steam, Epic, or a
  // desktop shortcut still get their time counted.
  registerAmbientGames(readGames())
  startPlaytimeWatcher()
  // Mirror whatever is being played into Discord Rich Presence.
  const playtimeSettings = getSettings()
  setCustomArt(playtimeSettings.discordCustomArt)
  setLauncherArt(playtimeSettings.discordLauncherArt)
  configureDiscordPresence(
    playtimeSettings.discordRichPresence,
    playtimeSettings.discordClientId
  )
  // Show the card immediately, then upgrade it with looked-up box art when the
  // entry is a hand-added executable that has no public image of its own.
  let presenceToken = 0
  onPlayActivityChange((active) => {
    const token = ++presenceToken
    if (!active) {
      setDiscordGame(null)
      return
    }
    setDiscordGame(active.game, active.startedAt)
    void resolvePresenceArt(active.game).then((art) => {
      if (!art || token !== presenceToken) return
      // Nothing to upgrade when the card already shows this image.
      if (artUrlFor(active.game) === art) return
      setDiscordGame({ ...active.game, imageUrl: art }, active.startedAt)
    })
  })
  const win = createWindow()
  // Bring back the tabs from the last session, without showing the browser.
  void restoreBrowserSession(win)
  // Resolving a Discord theme can involve fetching remote @imports; do it after
  // the window exists so startup stays instant and the palette streams in.
  void primeDiscordTheme()
  setupDownloadRouting()

  // Import new store games after the window is up, so startup stays quick.
  setTimeout(() => {
    void autoScanGameStores().then((summary) => {
      if (!summary || summary.added === 0) return
      const launcherNames = (summary.launchers ?? [])
        .filter((launcher) => launcher.supported && launcher.games > 0)
        .map((launcher) => launcher.label)
      const stores = [
        summary.steam > 0 ? 'Steam' : null,
        summary.epic > 0 ? 'Epic' : null,
        summary.xbox > 0 ? 'Xbox' : null,
        ...launcherNames
      ]
        .filter(Boolean)
        .join(', ')
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(
          'app:notify',
          `Added ${summary.added} game${summary.added === 1 ? '' : 's'} from ${stores} to your library.`
        )
      }
    })
  }, 2500)
  void setupAdBlocker()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Fold the time still on the clock into the playtime file before the app goes,
// and take the Discord card down.
app.on('before-quit', () => {
  disposeDiscordPresence()
  flushPlaySessions()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
