import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  BrowserState,
  DirectDownload,
  GameKind,
  GameUpdate,
  LibraryFilter,
  LibrarySort,
  HarborApi,
  QbConnectionSettings,
  Rect,
  Settings,
  SiteInput,
  ThemeState,
  ThemeUpdate
} from '../shared/types'

const api: HarborApi = {
  sites: {
    list: () => ipcRenderer.invoke('sites:list'),
    add: (input: SiteInput) => ipcRenderer.invoke('sites:add', input),
    update: (id: string, input: SiteInput) => ipcRenderer.invoke('sites:update', id, input),
    remove: (id: string) => ipcRenderer.invoke('sites:remove', id),
    refreshIcon: (id: string) => ipcRenderer.invoke('sites:refreshIcon', id),
    refreshAllIcons: () => ipcRenderer.invoke('sites:refreshAllIcons'),
    reorder: (ids: string[]) => ipcRenderer.invoke('sites:reorder', ids),
    folders: () => ipcRenderer.invoke('sites:folders'),
    createFolder: (siteId: string, targetSiteId: string) =>
      ipcRenderer.invoke('sites:createFolder', siteId, targetSiteId),
    addToFolder: (folderId: string, siteId: string) =>
      ipcRenderer.invoke('sites:addToFolder', folderId, siteId),
    removeFromFolder: (siteId: string) => ipcRenderer.invoke('sites:removeFromFolder', siteId),
    renameFolder: (folderId: string, name: string) =>
      ipcRenderer.invoke('sites:renameFolder', folderId, name),
    ungroupFolder: (folderId: string) => ipcRenderer.invoke('sites:ungroupFolder', folderId)
  },
  games: {
    list: () => ipcRenderer.invoke('games:list'),
    add: () => ipcRenderer.invoke('games:add'),
    addFromStore: (url: string) => ipcRenderer.invoke('games:addFromStore', url),
    update: (id: string, input: GameUpdate) => ipcRenderer.invoke('games:update', id, input),
    chooseExecutable: (id: string) => ipcRenderer.invoke('games:chooseExecutable', id),
    applyStore: (id: string, url: string) => ipcRenderer.invoke('games:applyStore', id, url),
    scanStores: () => ipcRenderer.invoke('games:scanStores'),
    launchers: () => ipcRenderer.invoke('games:launchers'),
    restoreHidden: () => ipcRenderer.invoke('games:restoreHidden'),
    install: (id: string) => ipcRenderer.invoke('games:install', id),
    preview: (id: string) => ipcRenderer.invoke('games:preview', id),
    setHidden: (id: string, hidden: boolean) =>
      ipcRenderer.invoke('games:setHidden', id, hidden),
    fallbackArt: (id: string) => ipcRenderer.invoke('games:fallbackArt', id),
    repairCoverArt: (id?: string) => ipcRenderer.invoke('games:repairCoverArt', id),
    refreshMetadata: (id: string) => ipcRenderer.invoke('games:refreshMetadata', id),
    clearMetadataCache: () => ipcRenderer.invoke('games:clearMetadataCache'),
    igdbStatus: () => ipcRenderer.invoke('games:igdbStatus'),
    steamGridDbStatus: () => ipcRenderer.invoke('games:sgdbStatus'),
    clearSteamGridDbCache: () => ipcRenderer.invoke('games:clearSgdbCache'),
    resolveOwnedArt: () => ipcRenderer.invoke('games:resolveOwnedArt'),
    launchboxInfo: () => ipcRenderer.invoke('games:launchboxInfo'),
    buildLaunchbox: () => ipcRenderer.invoke('games:buildLaunchbox'),
    fillMissingArt: () => ipcRenderer.invoke('games:fillMissingArt'),
    searchSteam: (term: string) => ipcRenderer.invoke('games:searchSteam', term),
    setKind: (id: string, kind: GameKind | null) => ipcRenderer.invoke('games:setKind', id, kind),
    launch: (id: string) => ipcRenderer.invoke('games:launch', id),
    openStore: (id: string) => ipcRenderer.invoke('games:openStore', id),
    remove: (id: string) => ipcRenderer.invoke('games:remove', id),
    showInFolder: (id: string) => ipcRenderer.invoke('games:showInFolder', id),
    reorderManual: (ids: string[]) => ipcRenderer.invoke('games:reorderManual', ids),
    onChanged: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('games:changed', listener)
      return () => {
        ipcRenderer.removeListener('games:changed', listener)
      }
    }
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (settings: Settings) => ipcRenderer.invoke('settings:save', settings),
    setSidebarWidth: (width: number) => ipcRenderer.invoke('settings:setSidebarWidth', width),
    setSidebarOrder: (order: string[]) => ipcRenderer.invoke('settings:setSidebarOrder', order),
    setLibraryCardSize: (size: number) =>
      ipcRenderer.invoke('settings:setLibraryCardSize', size),
    setLibraryView: (view: { filter: LibraryFilter; query: string }) =>
      ipcRenderer.invoke('settings:setLibraryView', view),
    setLibrarySort: (sort: LibrarySort) =>
      ipcRenderer.invoke('settings:setLibrarySort', sort),
    dataFolder: () => ipcRenderer.invoke('settings:dataFolder'),
    openDataFolder: () => ipcRenderer.invoke('settings:openDataFolder')
  },
  discord: {
    chooseCustomArt: () => ipcRenderer.invoke('discord:chooseCustomArt'),
    setBrowsing: (tab: string) => ipcRenderer.invoke('discord:setBrowsing', tab)
  },
  fdm: {
    info: () => ipcRenderer.invoke('fdm:info'),
    chooseExecutable: () => ipcRenderer.invoke('fdm:chooseExecutable'),
    add: (links: string[]) => ipcRenderer.invoke('fdm:add', links),
    open: () => ipcRenderer.invoke('fdm:open')
  },
  themes: {
    get: () => ipcRenderer.invoke('themes:get'),
    update: (patch: ThemeUpdate) => ipcRenderer.invoke('themes:update', patch),
    chooseBackground: () => ipcRenderer.invoke('themes:chooseBackground'),
    clearBackground: () => ipcRenderer.invoke('themes:clearBackground'),
    wallpaperEngine: (force = false) => ipcRenderer.invoke('themes:wallpaperEngine', force),
    applyWallpaper: (projectPath: string) =>
      ipcRenderer.invoke('themes:applyWallpaper', projectPath),
    openWallpaperEngine: () => ipcRenderer.invoke('themes:openWallpaperEngine'),
    showWallpaper: (projectPath: string) =>
      ipcRenderer.invoke('themes:showWallpaper', projectPath),
    discordInfo: () => ipcRenderer.invoke('themes:discordInfo'),
    importDiscordTheme: () => ipcRenderer.invoke('themes:importDiscordTheme'),
    openDiscordFolder: (source: string) =>
      ipcRenderer.invoke('themes:openDiscordFolder', source),
    selectDiscordTheme: (path: string | null, apply: boolean) =>
      ipcRenderer.invoke('themes:selectDiscordTheme', path, apply),
    installFromUrl: (url: string) => ipcRenderer.invoke('themes:installFromUrl', url),
    installFromFile: () => ipcRenderer.invoke('themes:installFromFile'),
    wallpapers: () => ipcRenderer.invoke('themes:wallpapers'),
    applyWallpaperFile: (path: string) =>
      ipcRenderer.invoke('themes:applyWallpaperFile', path),
    removeWallpaperFile: (path: string) =>
      ipcRenderer.invoke('themes:removeWallpaperFile', path),
    onChanged: (callback: (theme: ThemeState) => void) => {
      const listener = (_event: IpcRendererEvent, theme: ThemeState): void => callback(theme)
      ipcRenderer.on('themes:changed', listener)
      return () => {
        ipcRenderer.removeListener('themes:changed', listener)
      }
    }
  },
  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    pause: (id: string) => ipcRenderer.invoke('downloads:pause', id),
    resume: (id: string) => ipcRenderer.invoke('downloads:resume', id),
    cancel: (id: string) => ipcRenderer.invoke('downloads:cancel', id),
    remove: (id: string) => ipcRenderer.invoke('downloads:remove', id),
    clearFinished: () => ipcRenderer.invoke('downloads:clearFinished'),
    openFile: (id: string) => ipcRenderer.invoke('downloads:openFile', id),
    openFolder: (id: string) => ipcRenderer.invoke('downloads:openFolder', id),
    onUpdated: (callback: (downloads: DirectDownload[]) => void) => {
      const listener = (_event: IpcRendererEvent, downloads: DirectDownload[]): void =>
        callback(downloads)
      ipcRenderer.on('downloads:updated', listener)
      return () => {
        ipcRenderer.removeListener('downloads:updated', listener)
      }
    }
  },
  qb: {
    snapshot: () => ipcRenderer.invoke('qb:snapshot'),
    test: (settings: QbConnectionSettings) => ipcRenderer.invoke('qb:test', settings),
    add: (urls: string[]) => ipcRenderer.invoke('qb:add', urls),
    pause: (hash: string) => ipcRenderer.invoke('qb:pause', hash),
    resume: (hash: string) => ipcRenderer.invoke('qb:resume', hash),
    remove: (hash: string, deleteFiles: boolean) => ipcRenderer.invoke('qb:remove', hash, deleteFiles),
    openPath: (path: string) => ipcRenderer.invoke('qb:openPath', path)
  },
  browser: {
    open: (url: string) => ipcRenderer.invoke('browser:open', url),
    close: () => ipcRenderer.invoke('browser:close'),
    activateTab: (id: string) => ipcRenderer.invoke('browser:activateTab', id),
    closeTab: (id: string) => ipcRenderer.invoke('browser:closeTab', id),
    reorderTabs: (ids: string[]) => ipcRenderer.invoke('browser:reorderTabs', ids),
    // DOMRect loses its values in structured clone — always send a plain rectangle.
    setBounds: (rect: Rect) =>
      ipcRenderer.send('browser:setBounds', {
        x: Number(rect.x) || 0,
        y: Number(rect.y) || 0,
        width: Number(rect.width) || 0,
        height: Number(rect.height) || 0
      }),
    setVisible: (visible: boolean) => ipcRenderer.send('browser:setVisible', visible),
    back: () => ipcRenderer.send('browser:back'),
    forward: () => ipcRenderer.send('browser:forward'),
    reload: () => ipcRenderer.send('browser:reload'),
    stop: () => ipcRenderer.send('browser:stop'),
    openExternal: (url: string) => ipcRenderer.invoke('browser:openExternal', url),
    getState: () => ipcRenderer.invoke('browser:getState'),
    onState: (callback: (state: BrowserState | null) => void) => {
      const listener = (_event: IpcRendererEvent, state: BrowserState | null): void => callback(state)
      ipcRenderer.on('browser:state', listener)
      return () => {
        ipcRenderer.removeListener('browser:state', listener)
      }
    }
  },
  app: {
    version: () => ipcRenderer.invoke('app:version'),
    platform: process.platform,
    copyText: (text: string) => ipcRenderer.invoke('app:copyText', text),
    onNotify: (callback: (message: string) => void) => {
      const listener = (_event: IpcRendererEvent, message: string): void => callback(message)
      ipcRenderer.on('app:notify', listener)
      return () => {
        ipcRenderer.removeListener('app:notify', listener)
      }
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
