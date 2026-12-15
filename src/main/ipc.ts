import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import {
  listSites,
  addSite,
  updateSite,
  removeSite,
  refreshSiteIcon,
  refreshAllSiteIcons,
  reorderSites,
  listFolders,
  createSiteFolder,
  addSiteToFolder,
  removeSiteFromFolder,
  renameSiteFolder,
  ungroupSiteFolder
} from './sites'
import {
  listGames,
  addGame,
  addGameFromStore,
  updateGame,
  chooseGameExecutable,
  applyStoreMetadataToGame,
  launchGame,
  installGame,
  getGamePreview,
  setGameHidden,
  setGameKind,
  fallbackGameArt,
  repairCoverArt,
  refreshGameMetadata,
  resolveOwnedArt,
  openGameStore,
  removeGame,
  reorderManualGames,
  showGameInFolder
} from './games'
import { searchSteam } from './stores'
import { restoreHiddenStoreGames, scanGameStores } from './store-scan'
import { listDetectedLaunchers } from './launchers'
import { buildLaunchBoxIndex, fillMissingBoxArt, getLaunchBoxInfo } from './launchbox'
import { clearIgdbCache, testIgdbCredentials } from './igdb'
import { clearSteamGridDbCache, testSteamGridDbKey } from './steamgriddb'
import { getSettings, saveSettings, dataDir } from './store'
import { setAdBlockingEnabled } from './adblock'
import { configureDiscordPresence, setBrowsingLocation, setDiscordGame } from './discord'
import { hasActivePlaySession } from './playtime'
import { chooseCustomArt } from './custom-art'
import { setCustomArt, setLauncherArt } from './art-url'
import { getFdmInfo, chooseFdmExecutable, addFdmDownloads, openFdm } from './fdm'
import {
  getThemeState,
  updateTheme,
  chooseThemeBackground,
  clearThemeBackground,
  getWallpaperEngine,
  applyWallpaperEngine,
  openWallpaperEngine,
  showWallpaperProject,
  getDiscordThemeInfo,
  importDiscordTheme,
  openDiscordThemeFolder,
  selectDiscordTheme,
  installOnlineTheme,
  installOnlineThemeFromFile,
  listThemeWallpapers,
  applyDownloadedWallpaper,
  removeDownloadedWallpaper
} from './themes'
import {
  listDirectDownloads,
  pauseDirectDownload,
  resumeDirectDownload,
  cancelDirectDownload,
  removeDirectDownload,
  clearFinishedDirectDownloads,
  openDirectDownload,
  showDirectDownloadInFolder
} from './direct-downloads'
import {
  getQbSnapshot,
  testQbConnection,
  addTorrents,
  pauseTorrent,
  resumeTorrent,
  removeTorrent
} from './qbittorrent'
import {
  openSite,
  activateTab,
  closeTab,
  reorderTabs,
  closeBrowser,
  setBrowserBounds,
  setBrowserVisible,
  getBrowserState,
  browserBack,
  browserForward,
  browserReload,
  browserStop,
  browserOpenExternal,
  setBrowserDarkSites
} from './browser'
import type {
  GameKind,
  GameUpdate,
  LibrarySort,
  QbConnectionSettings,
  Rect,
  Settings,
  SiteInput,
  ThemeUpdate
} from '../shared/types'

export function registerIpcHandlers(): void {
  ipcMain.handle('sites:list', () => listSites())
  ipcMain.handle('sites:add', (_event, input: SiteInput) => addSite(input))
  ipcMain.handle('sites:update', (_event, id: string, input: SiteInput) => updateSite(id, input))
  ipcMain.handle('sites:remove', (_event, id: string) => removeSite(id))
  ipcMain.handle('sites:refreshIcon', (_event, id: string) => refreshSiteIcon(id))
  ipcMain.handle('sites:refreshAllIcons', () => refreshAllSiteIcons())
  ipcMain.handle('sites:reorder', (_event, ids: string[]) => reorderSites(ids))
  ipcMain.handle('sites:folders', () => listFolders())
  ipcMain.handle('sites:createFolder', (_event, siteId: string, targetSiteId: string) =>
    createSiteFolder(siteId, targetSiteId)
  )
  ipcMain.handle('sites:addToFolder', (_event, folderId: string, siteId: string) =>
    addSiteToFolder(folderId, siteId)
  )
  ipcMain.handle('sites:removeFromFolder', (_event, siteId: string) =>
    removeSiteFromFolder(siteId)
  )
  ipcMain.handle('sites:renameFolder', (_event, folderId: string, name: string) =>
    renameSiteFolder(folderId, name)
  )
  ipcMain.handle('sites:ungroupFolder', (_event, folderId: string) => ungroupSiteFolder(folderId))

  ipcMain.handle('games:list', () => listGames())
  ipcMain.handle('games:launchers', () => listDetectedLaunchers())
  ipcMain.handle('games:add', (event) => addGame(BrowserWindow.fromWebContents(event.sender)))
  ipcMain.handle('games:addFromStore', (_event, url: string) => addGameFromStore(url))
  ipcMain.handle('games:update', (_event, id: string, input: GameUpdate) => updateGame(id, input))
  ipcMain.handle('games:chooseExecutable', (event, id: string) =>
    chooseGameExecutable(BrowserWindow.fromWebContents(event.sender), id)
  )
  ipcMain.handle('games:applyStore', (_event, id: string, url: string) =>
    applyStoreMetadataToGame(id, url)
  )
  ipcMain.handle('games:searchSteam', (_event, term: string) => searchSteam(term))
  ipcMain.handle('games:setKind', (_event, id: string, kind: GameKind | null) => setGameKind(id, kind))
  ipcMain.handle('games:scanStores', () => scanGameStores())
  ipcMain.handle('games:restoreHidden', () => restoreHiddenStoreGames())
  ipcMain.handle('games:install', (_event, id: string) => installGame(id))
  ipcMain.handle('games:preview', (_event, id: string) => getGamePreview(id))
  ipcMain.handle('games:setHidden', (_event, id: string, hidden: boolean) =>
    setGameHidden(id, hidden)
  )
  ipcMain.handle('games:fallbackArt', (_event, id: string) => fallbackGameArt(id))
  ipcMain.handle('games:repairCoverArt', (_event, id?: string) => repairCoverArt(id))
  ipcMain.handle('games:refreshMetadata', (_event, id: string) => refreshGameMetadata(id))
  ipcMain.handle('games:clearMetadataCache', () => clearIgdbCache())
  ipcMain.handle('games:igdbStatus', () => testIgdbCredentials())
  ipcMain.handle('games:sgdbStatus', () => testSteamGridDbKey())
  ipcMain.handle('games:clearSgdbCache', () => clearSteamGridDbCache())
  ipcMain.handle('games:resolveOwnedArt', () => resolveOwnedArt())
  ipcMain.handle('games:launchboxInfo', () => getLaunchBoxInfo())
  ipcMain.handle('games:buildLaunchbox', () => buildLaunchBoxIndex())
  ipcMain.handle('games:fillMissingArt', () => fillMissingBoxArt())
  ipcMain.handle('games:launch', (_event, id: string) => launchGame(id))
  ipcMain.handle('games:openStore', (_event, id: string) => openGameStore(id))
  ipcMain.handle('games:remove', (_event, id: string) => removeGame(id))
  ipcMain.handle('games:reorderManual', (_event, ids: string[]) => reorderManualGames(ids))
  ipcMain.handle('games:showInFolder', (_event, id: string) => showGameInFolder(id))

  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:setSidebarWidth', (_event, width: number) => {
    const settings = getSettings()
    const next = Math.max(72, Math.min(360, Math.round(Number(width) || settings.sidebarWidth)))
    saveSettings({ ...settings, sidebarWidth: next })
  })
  ipcMain.handle('settings:setSidebarOrder', (_event, order: string[]) => {
    const settings = getSettings()
    const known = ['sites', 'library', 'themes', 'downloads', 'settings']
    const cleaned = Array.isArray(order)
      ? [...new Set(order.filter((id) => known.includes(id)))]
      : []
    for (const id of known) {
      if (!cleaned.includes(id)) cleaned.push(id)
    }
    saveSettings({ ...settings, sidebarOrder: cleaned })
  })
  ipcMain.handle('settings:setLibrarySort', (_event, sort: string) => {
    const settings = getSettings()
    const next: LibrarySort =
      sort === 'az' || sort === 'za' || sort === 'played-desc' || sort === 'played-asc'
        ? sort
        : 'default'
    saveSettings({ ...settings, librarySort: next })
  })
  ipcMain.handle('settings:setLibraryCardSize', (_event, size: number) => {
    const settings = getSettings()
    const next = Math.max(
      120,
      Math.min(300, Math.round(Number(size) || settings.libraryCardSize))
    )
    saveSettings({ ...settings, libraryCardSize: next })
  })
  ipcMain.handle(
    'settings:setLibraryView',
    (_event, view: { filter?: string; query?: string }) => {
      const settings = getSettings()
      const filters = ['all', 'installed', 'steam', 'epic', 'xbox', 'other', 'exe', 'hidden']
      const requested = typeof view?.filter === 'string' ? view.filter : ''
      const filter =
        filters.includes(requested) || requested.startsWith('launcher:')
          ? (requested as typeof settings.libraryFilter)
          : settings.libraryFilter
      const query =
        typeof view?.query === 'string' ? view.query.slice(0, 200) : settings.libraryQuery
      saveSettings({ ...settings, libraryFilter: filter, libraryQuery: query })
    }
  )
  ipcMain.handle('settings:save', (_event, settings: Settings) => {
    saveSettings(settings)
    setBrowserDarkSites(settings.darkSites)
    setAdBlockingEnabled(settings.blockAds)
    setCustomArt(settings.discordCustomArt)
    setLauncherArt(settings.discordLauncherArt)
    configureDiscordPresence(settings.discordRichPresence, settings.discordClientId)
    return getSettings()
  })
  ipcMain.handle('discord:chooseCustomArt', (event) =>
    chooseCustomArt(BrowserWindow.fromWebContents(event.sender))
  )
  let browsingTimer: NodeJS.Timeout | null = null
  ipcMain.handle('discord:setBrowsing', (_event, tab: string) => {
    setBrowsingLocation(tab)
    // Only the idle card follows the sidebar; a running game keeps the card.
    if (hasActivePlaySession()) return
    // Discord rate-limits activity updates, so quick tab hopping is coalesced.
    if (browsingTimer) clearTimeout(browsingTimer)
    browsingTimer = setTimeout(() => {
      browsingTimer = null
      if (!hasActivePlaySession()) setDiscordGame(null)
    }, 600)
    browsingTimer.unref?.()
  })
  ipcMain.handle('fdm:info', () => getFdmInfo())
  ipcMain.handle('fdm:chooseExecutable', (event) =>
    chooseFdmExecutable(BrowserWindow.fromWebContents(event.sender))
  )
  ipcMain.handle('fdm:add', (_event, links: string[]) => addFdmDownloads(links))
  ipcMain.handle('fdm:open', () => openFdm())

  ipcMain.handle('themes:get', () => getThemeState())
  ipcMain.handle('themes:update', (_event, patch: ThemeUpdate) => updateTheme(patch))
  ipcMain.handle('themes:chooseBackground', (event) =>
    chooseThemeBackground(BrowserWindow.fromWebContents(event.sender))
  )
  ipcMain.handle('themes:clearBackground', () => clearThemeBackground())
  ipcMain.handle('themes:wallpaperEngine', (_event, force?: boolean) =>
    getWallpaperEngine(Boolean(force))
  )
  ipcMain.handle('themes:applyWallpaper', (_event, projectPath: string) =>
    applyWallpaperEngine(projectPath)
  )
  ipcMain.handle('themes:openWallpaperEngine', () => openWallpaperEngine())
  ipcMain.handle('themes:showWallpaper', (_event, projectPath: string) => {
    showWallpaperProject(projectPath)
  })
  ipcMain.handle('themes:discordInfo', () => getDiscordThemeInfo())
  ipcMain.handle('themes:importDiscordTheme', (event) =>
    importDiscordTheme(BrowserWindow.fromWebContents(event.sender))
  )
  ipcMain.handle('themes:openDiscordFolder', (_event, source: string) =>
    openDiscordThemeFolder(source)
  )
  ipcMain.handle('themes:installFromUrl', (_event, url: string) => installOnlineTheme(url))
  ipcMain.handle('themes:installFromFile', (event) =>
    installOnlineThemeFromFile(BrowserWindow.fromWebContents(event.sender))
  )
  ipcMain.handle('themes:wallpapers', () => listThemeWallpapers())
  ipcMain.handle('themes:applyWallpaperFile', (_event, path: string) =>
    applyDownloadedWallpaper(path)
  )
  ipcMain.handle('themes:removeWallpaperFile', (_event, path: string) =>
    removeDownloadedWallpaper(path)
  )
  ipcMain.handle('themes:selectDiscordTheme', (_event, path: string | null, apply: boolean) =>
    selectDiscordTheme(path, apply)
  )

  ipcMain.handle('downloads:list', () => listDirectDownloads())
  ipcMain.handle('downloads:pause', (_event, id: string) => pauseDirectDownload(id))
  ipcMain.handle('downloads:resume', (_event, id: string) => resumeDirectDownload(id))
  ipcMain.handle('downloads:cancel', (_event, id: string) => cancelDirectDownload(id))
  ipcMain.handle('downloads:remove', (_event, id: string) => removeDirectDownload(id))
  ipcMain.handle('downloads:clearFinished', () => clearFinishedDirectDownloads())
  ipcMain.handle('downloads:openFile', (_event, id: string) => openDirectDownload(id))
  ipcMain.handle('downloads:openFolder', (_event, id: string) => {
    showDirectDownloadInFolder(id)
  })

  ipcMain.handle('settings:dataFolder', () => dataDir())
  ipcMain.handle('settings:openDataFolder', async () => {
    await shell.openPath(dataDir())
  })

  ipcMain.handle('qb:snapshot', () => getQbSnapshot(getSettings().qbittorrent))
  ipcMain.handle('qb:test', (_event, settings: QbConnectionSettings) => testQbConnection(settings))
  ipcMain.handle('qb:add', (_event, urls: string[]) => addTorrents(getSettings().qbittorrent, urls))
  ipcMain.handle('qb:pause', (_event, hash: string) => pauseTorrent(getSettings().qbittorrent, hash))
  ipcMain.handle('qb:resume', (_event, hash: string) => resumeTorrent(getSettings().qbittorrent, hash))
  ipcMain.handle('qb:remove', (_event, hash: string, deleteFiles: boolean) =>
    removeTorrent(getSettings().qbittorrent, hash, deleteFiles)
  )
  ipcMain.handle('qb:openPath', async (_event, path: string) => {
    if (!path) return
    await shell.openPath(path)
  })

  ipcMain.handle('browser:open', (event, url: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error('Window not found.')
    return openSite(win, url)
  })
  ipcMain.handle('browser:close', () => closeBrowser())
  ipcMain.handle('browser:activateTab', (_event, id: string) => activateTab(id))
  ipcMain.handle('browser:closeTab', (_event, id: string) => closeTab(id))
  ipcMain.handle('browser:reorderTabs', (_event, ids: string[]) => reorderTabs(ids))
  ipcMain.on('browser:setBounds', (_event, rect: Rect) => setBrowserBounds(rect))
  ipcMain.on('browser:setVisible', (_event, value: boolean) => setBrowserVisible(value))
  ipcMain.on('browser:back', () => browserBack())
  ipcMain.on('browser:forward', () => browserForward())
  ipcMain.on('browser:reload', () => browserReload())
  ipcMain.on('browser:stop', () => browserStop())
  ipcMain.handle('browser:openExternal', (_event, url: string) => browserOpenExternal(url))
  ipcMain.handle('browser:getState', () => getBrowserState())
  ipcMain.on('browser:darkSites:get', (event) => {
    event.returnValue = getSettings().darkSites
  })

  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:copyText', (_event, text: string) => {
    clipboard.writeText(text)
  })
}
