import { app, BrowserWindow, Menu, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc'
import { primeDiscordTheme } from './themes'
import { closeBrowser } from './browser'
import { setupAdBlocker } from './adblock'
import { setupDownloadRouting } from './downloads'
import { startMediaServer } from './media'

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1024,
    minHeight: 660,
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
  win.on('close', () => closeBrowser())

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
  createWindow()
  // Resolving a Discord theme can involve fetching remote @imports; do it after
  // the window exists so startup stays instant and the palette streams in.
  void primeDiscordTheme()
  setupDownloadRouting()
  void setupAdBlocker()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
