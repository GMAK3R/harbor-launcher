import { app, BrowserWindow, Menu, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc'
import { closeBrowser } from './browser'
import { setupAdBlocker } from './adblock'
import { setupDownloadRouting } from './downloads'

let mainWindow: BrowserWindow | null = null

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

  mainWindow = win
  win.on('ready-to-show', () => win.show())
  win.on('close', () => closeBrowser())
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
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

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'
  Menu.setApplicationMenu(null)
  registerIpcHandlers()
  createWindow()
  setupDownloadRouting(() => mainWindow)
  void setupAdBlocker()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
