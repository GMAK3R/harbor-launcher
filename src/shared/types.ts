export interface SiteFolder {
  id: string
  name: string
  createdAt: number
}

export interface FolderSnapshot {
  sites: Site[]
  folders: SiteFolder[]
}

export interface Site {
  id: string
  name: string
  url: string
  /** Set when the site lives inside a folder tile. */
  folderId?: string
  /** Data URL for the icon, resolved by the main process. */
  icon?: string
  /** Opt-in: hand direct downloads from this site to Free Download Manager. */
  routeDownloadsToFdm: boolean
  createdAt: number
}

export interface SiteInput {
  name: string
  url: string
  /** undefined = keep the existing icon, null = remove it, string = new image data URL */
  iconDataUrl?: string | null
  /** undefined = leave the per-site FDM routing preference unchanged */
  routeDownloadsToFdm?: boolean
}

export type GameSource = 'manual' | 'steam' | 'epic' | 'xbox' | 'launcher'

export type LibraryFilter =
  | 'all'
  | 'installed'
  | 'steam'
  | 'epic'
  | 'xbox'
  | 'other'
  | 'exe'
  | 'hidden'
  | `launcher:${string}`

export interface LauncherDetection {
  id: string
  label: string
  path: string | null
  /** Harbor can import installed games from this launcher. */
  supported: boolean
  games: number
}

export interface LaunchBoxInfo {
  ready: boolean
  games: number
  builtAt: number | null
  building: boolean
}

export type GameKind = 'game' | 'demo' | 'tool' | 'server' | 'soundtrack' | 'other'

export type LibrarySort = 'default' | 'az' | 'za' | 'played-desc' | 'played-asc'

/** Which image the Discord card uses for a game. */
export type DiscordArtChoice = 'auto' | 'custom'

export interface Game {
  id: string
  name: string
  /** What the entry is: a game, demo, dedicated server, tool, soundtrack… */
  kind?: GameKind
  /** True when the type was picked by hand instead of detected. */
  kindManual?: boolean
  exePath?: string
  icon?: string
  /** Box art fetched from an official store page. */
  cover?: string
  store?: string
  storeUrl?: string
  description?: string
  /** e.g. "Very Positive · 94% of 12,345" */
  review?: string
  /** Where the entry came from; store entries launch through their client. */
  source?: GameSource
  /** Steam app id or Epic AppName, used for protocol launching. */
  storeId?: string
  /** Xbox app launch id (`<package family name>!<application id>`), or a launcher URI. */
  launchTarget?: string
  /** Extra arguments for launcher executables (e.g. Prism --launch <id>). */
  launchArgs?: string[]
  /** Epic namespace/item ids, used to build the install deep link. */
  namespaceId?: string
  itemId?: string
  /** Install folder, used for "Show in folder" and rescans. */
  installPath?: string
  /** False for owned store games that are not installed yet. */
  installed?: boolean
  /** Remote box art URL for entries that are not cached locally. */
  imageUrl?: string
  /** Hidden from the normal library view; shown under the Hidden filter. */
  hidden?: boolean
  /** Discord card image: the game's own box art, or the custom image. */
  discordArt?: DiscordArtChoice
  /** Position among hand-added entries, set by dragging in the Library. */
  manualOrder?: number
  /** Total seconds played, merging Harbor's tracking with the client's counter. */
  playtime?: number
  /** Launcher that supplied the playtime, when it is the source of the total. */
  playtimeSource?: string
  /** Epoch ms of the last time the game was seen running. */
  lastPlayedAt?: number
  addedAt: number
}

export interface GameMetaTrailer {
  name: string
  url: string
  thumbnail: string | null
}

export interface GameMetaStoreLink {
  label: string
  url: string
}

/** Game details pulled from IGDB for the Library detail sheet. */
export interface GameMeta {
  source: 'igdb'
  name: string
  /** IGDB game page. */
  url: string
  summary: string | null
  genres: string[]
  platforms: string[]
  developers: string[]
  publishers: string[]
  /** ISO date (YYYY-MM-DD). */
  releaseDate: string | null
  /** 0-10, as shown on IGDB. */
  rating: number | null
  ratingCount: number | null
  coverUrl: string | null
  screenshots: string[]
  trailers: GameMetaTrailer[]
  storeLinks: GameMetaStoreLink[]
  keywords: string[]
}

export interface GamePreview {
  description: string | null
  images: string[]
  /** IGDB details, when the game could be matched. */
  meta?: GameMeta | null
}

/** Result of a manual metadata refresh. */
export interface GameMetaRefresh {
  meta: GameMeta | null
  game: Game
  /** True when a new cover was written (IGDB or SteamGridDB). */
  cover: boolean
  /** False when no Twitch keys are saved, so IGDB had to be scraped. */
  configured: boolean
}

/** Whether SteamGridDB box art is ready, shown in Settings. */
export interface SteamGridDbStatus {
  /** True when a SteamGridDB API key is saved. */
  configured: boolean
  /** True when SteamGridDB accepted that key just now. */
  connected: boolean
  /** Number of cached cover matches on disk. */
  cached: number
  error: string | null
}

/** Whether IGDB lookups are ready, shown in Settings. */
export interface IgdbStatus {
  /** True when a Twitch client id and secret are saved. */
  configured: boolean
  /** True when the API accepted those credentials just now. */
  connected: boolean
  /** Number of cached game matches on disk. */
  cached: number
  error: string | null
}

export interface StoreScanSummary {
  steam: number
  epic: number
  xbox: number
  /** Other launchers found on the PC, with how many games each provided. */
  launchers: LauncherDetection[]
  /** Owned games that are not installed yet. */
  owned: number
  added: number
  updated: number
  hidden: number
  errors: string[]
  games: Game[]
}

export interface GameUpdate {
  name?: string
  description?: string
  discordArt?: DiscordArtChoice
  /** undefined = unchanged, null = remove, string = new image data URL */
  coverDataUrl?: string | null
}

export interface SteamSearchResult {
  appId: string
  name: string
  image?: string
}

export interface QbConnectionSettings {
  url: string
  username: string
  password: string
}

export type ThemeBackgroundKind = 'none' | 'image' | 'video' | 'web'

export interface ThemeSettings {
  accent: string
  backgroundPath: string
  backgroundKind: ThemeBackgroundKind
  backgroundName: string
  backgroundSource: string
  dim: number
  blur: number
  discordThemePath: string
  /** Retint Harbor with the palette of the selected Discord theme. */
  applyDiscordTheme: boolean
  /** Also inject the theme CSS into Discord pages opened inside Harbor. */
  discordInjectIntoPages: boolean
  /** Cached palette so the theme applies instantly on launch. */
  discordPalette: DiscordPalette | null
  /** Cached copy of the theme's wallpaper artwork, if it references one. */
  discordArtworkPath: string
  /** Use that artwork as the launcher background. */
  discordUseArtwork: boolean
}

/** Palette pulled from a Discord theme's CSS and mapped onto Harbor's tokens. */
export interface DiscordPalette {
  background: string
  panel: string
  elevated: string
  text: string
  textMuted: string
  accent: string
  scheme: 'dark' | 'light'
}

export interface ThemeState extends ThemeSettings {
  backgroundUrl: string | null
  discordArtworkUrl: string | null
}

export interface ThemeUpdate {
  accent?: string
  dim?: number
  blur?: number
  applyDiscordTheme?: boolean
  discordInjectIntoPages?: boolean
  discordUseArtwork?: boolean
}

export interface ThemeWallpaper {
  name: string
  path: string
  url: string | null
  kind: 'image' | 'video'
  active: boolean
}

export interface ThemeInstallResult {
  kind: 'discord' | 'wallpaper'
  theme: ThemeState
}

export interface WallpaperEngineItem {
  id: string
  title: string
  type: string
  supported: boolean
  previewUrl: string | null
  mediaUrl: string | null
  mediaPath: string | null
  projectPath: string
  folder: string
}

export interface WallpaperEngineInfo {
  installed: boolean
  enginePath: string | null
  wallpapers: WallpaperEngineItem[]
}

export interface DiscordThemeFolder {
  source: string
  path: string
  exists: boolean
  rootExists: boolean
}

export interface DiscordThemeItem {
  name: string
  path: string
  source: string
}

export interface DiscordThemeInfo {
  folders: DiscordThemeFolder[]
  themes: DiscordThemeItem[]
}

export interface Settings {
  qbittorrent: QbConnectionSettings
  /** Show the qBittorrent connection chip and offline banner in Downloads. Off by default. */
  showQbStatus: boolean
  iconSize: number
  /** Recolor embedded web pages with the Harbor dark theme. */
  darkSites: boolean
  /** Block ads and trackers on embedded web pages. */
  blockAds: boolean
  /** Optional override for the Free Download Manager executable. */
  fdmPath: string
  /** Import installed Steam and Epic games when Harbor starts. */
  scanStoresOnLaunch: boolean
  /** Optional Steam Web API key, used to list owned (not installed) games. */
  steamApiKey: string
  /** Fill box art and game details from IGDB.com. On by default. */
  igdbMetadata: boolean
  /** Optional Twitch application client id, used for the official IGDB API. */
  igdbClientId: string
  /** Optional Twitch application client secret. */
  igdbClientSecret: string
  /** Optional SteamGridDB API key, used for box art. */
  steamGridDbKey: string
  /** Store entries removed from the library, kept out of future scans. */
  ignoredStoreGames: string[]
  /** Minimum width of a Library box-art card, in pixels. */
  libraryCardSize: number
  /** Last Library store filter, kept across tab switches and restarts. */
  libraryFilter: LibraryFilter
  /** Last Library search query. */
  libraryQuery: string
  /** Library card order: launcher order, name A–Z or name Z–A. */
  librarySort: LibrarySort
  /** Share "Playing …" on Discord through Rich Presence. */
  discordRichPresence: boolean
  /** Optional https image or GIF shown instead of the automatic cover art. */
  discordCustomArt: string
  /** Optional https image or GIF shown on the idle launcher card. */
  discordLauncherArt: string
  /** Discord application (client) id used for Rich Presence. */
  discordClientId: string
  sidebarWidth: number
  /** Order of the sidebar destinations, changed by dragging them. */
  sidebarOrder: string[]
  theme: ThemeSettings
}

export interface FdmInfo {
  path: string | null
  detectedPath: string | null
}

export type DirectDownloadState =
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'interrupted'

export interface DirectDownload {
  id: string
  name: string
  url: string
  savePath: string
  receivedBytes: number
  totalBytes: number
  speed: number
  state: DirectDownloadState
  startedAt: number
}

export interface Torrent {
  hash: string
  name: string
  size: number
  progress: number
  dlspeed: number
  upspeed: number
  eta: number
  state: string
  savePath: string
  addedOn: number
  ratio: number
}

export interface QbSnapshot {
  configured: boolean
  connected: boolean
  error?: string
  version?: string
  torrents: Torrent[]
  dlSpeed: number
  upSpeed: number
}

export interface QbTestResult {
  ok: boolean
  version?: string
  error?: string
}

export interface BrowserTabInfo {
  id: string
  title: string
  url: string
  siteId: string | null
  loading: boolean
}

export interface BrowserState {
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  /** Site the active tab belongs to, when it was opened from a saved site. */
  siteId: string | null
  activeTabId: string
  tabs: BrowserTabInfo[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface CoverRepairResult {
  repaired: number
  games: Game[]
}

export interface HarborApi {
  sites: {
    list: () => Promise<Site[]>
    add: (input: SiteInput) => Promise<Site[]>
    update: (id: string, input: SiteInput) => Promise<Site[]>
    remove: (id: string) => Promise<Site[]>
    refreshIcon: (id: string) => Promise<Site[]>
    refreshAllIcons: () => Promise<Site[]>
    reorder: (ids: string[]) => Promise<Site[]>
    folders: () => Promise<SiteFolder[]>
    createFolder: (siteId: string, targetSiteId: string) => Promise<FolderSnapshot>
    addToFolder: (folderId: string, siteId: string) => Promise<FolderSnapshot>
    removeFromFolder: (siteId: string) => Promise<FolderSnapshot>
    renameFolder: (folderId: string, name: string) => Promise<SiteFolder[]>
    ungroupFolder: (folderId: string) => Promise<FolderSnapshot>
  }
  games: {
    list: () => Promise<Game[]>
    add: () => Promise<Game | null>
    addFromStore: (url: string) => Promise<Game>
    update: (id: string, input: GameUpdate) => Promise<Game[]>
    chooseExecutable: (id: string) => Promise<Game | null>
    applyStore: (id: string, url: string) => Promise<Game>
    scanStores: () => Promise<StoreScanSummary>
    launchers: () => Promise<LauncherDetection[]>
    restoreHidden: () => Promise<StoreScanSummary>
    install: (id: string) => Promise<void>
    preview: (id: string) => Promise<GamePreview>
    setHidden: (id: string, hidden: boolean) => Promise<Game[]>
    fallbackArt: (id: string) => Promise<Game[]>
    /** Rebuilds card art with the cover compositor (one game, or all). */
    repairCoverArt: (id?: string) => Promise<CoverRepairResult>
    /** Re-fetches IGDB details and box art for one game. */
    refreshMetadata: (id: string) => Promise<GameMetaRefresh>
    /** Throws away the cached IGDB lookups. */
    clearMetadataCache: () => Promise<void>
    /** Checks the saved Twitch credentials against IGDB. */
    igdbStatus: () => Promise<IgdbStatus>
    /** Checks the saved SteamGridDB key and clears its cover cache. */
    steamGridDbStatus: () => Promise<SteamGridDbStatus>
    clearSteamGridDbCache: () => Promise<void>
    resolveOwnedArt: () => Promise<Game[]>
    launchboxInfo: () => Promise<LaunchBoxInfo>
    buildLaunchbox: () => Promise<LaunchBoxInfo>
    fillMissingArt: () => Promise<Game[]>
    searchSteam: (term: string) => Promise<SteamSearchResult[]>
    /** Sets the content type by hand (null restores automatic detection). */
    setKind: (id: string, kind: GameKind | null) => Promise<Game[]>
    launch: (id: string) => Promise<void>
    openStore: (id: string) => Promise<void>
    remove: (id: string) => Promise<Game[]>
    showInFolder: (id: string) => Promise<void>
    /** Reorders hand-added (Exe) entries, in drag order. */
    reorderManual: (ids: string[]) => Promise<Game[]>
    /** Fires when tracked playtime changes (a game session ended). */
    onChanged: (callback: () => void) => () => void
  }
  settings: {
    get: () => Promise<Settings>
    save: (settings: Settings) => Promise<Settings>
    /** Persists only the sidebar width, leaving other settings untouched. */
    setSidebarWidth: (width: number) => Promise<void>
    /** Persists a new sidebar order after the items are dragged. */
    setSidebarOrder: (order: string[]) => Promise<void>
    /** Persists only the Library box-art size. */
    setLibraryCardSize: (size: number) => Promise<void>
    /** Persists only the Library filter/search state. */
    setLibraryView: (view: { filter: LibraryFilter; query: string }) => Promise<void>
    /** Persists only the Library card order. */
    setLibrarySort: (sort: LibrarySort) => Promise<void>
    dataFolder: () => Promise<string>
    openDataFolder: () => Promise<void>
  }
  discord: {
    /** Picks a local image or GIF and returns a hosted URL for it. */
    chooseCustomArt: () => Promise<string | null>
    /** Tells the idle Rich Presence card which sidebar page is open. */
    setBrowsing: (tab: string) => Promise<void>
  }
  fdm: {
    info: () => Promise<FdmInfo>
    chooseExecutable: () => Promise<string | null>
    add: (links: string[]) => Promise<void>
    open: () => Promise<void>
  }
  themes: {
    get: () => Promise<ThemeState>
    update: (patch: ThemeUpdate) => Promise<ThemeState>
    chooseBackground: () => Promise<ThemeState | null>
    clearBackground: () => Promise<ThemeState>
    wallpaperEngine: (force?: boolean) => Promise<WallpaperEngineInfo>
    applyWallpaper: (projectPath: string) => Promise<ThemeState>
    openWallpaperEngine: () => Promise<void>
    showWallpaper: (projectPath: string) => Promise<void>
    discordInfo: () => Promise<DiscordThemeInfo>
    importDiscordTheme: () => Promise<DiscordThemeInfo | null>
    openDiscordFolder: (source: string) => Promise<void>
    selectDiscordTheme: (path: string | null, apply: boolean) => Promise<ThemeState>
    installFromUrl: (url: string) => Promise<ThemeInstallResult>
    installFromFile: () => Promise<ThemeInstallResult | null>
    wallpapers: () => Promise<ThemeWallpaper[]>
    applyWallpaperFile: (path: string) => Promise<ThemeState>
    removeWallpaperFile: (path: string) => Promise<ThemeWallpaper[]>
    onChanged: (callback: (theme: ThemeState) => void) => () => void
  }
  downloads: {
    list: () => Promise<DirectDownload[]>
    pause: (id: string) => Promise<void>
    resume: (id: string) => Promise<void>
    cancel: (id: string) => Promise<void>
    remove: (id: string) => Promise<void>
    clearFinished: () => Promise<void>
    openFile: (id: string) => Promise<void>
    openFolder: (id: string) => Promise<void>
    onUpdated: (callback: (downloads: DirectDownload[]) => void) => () => void
  }
  qb: {
    snapshot: () => Promise<QbSnapshot>
    test: (settings: QbConnectionSettings) => Promise<QbTestResult>
    add: (urls: string[]) => Promise<void>
    pause: (hash: string) => Promise<void>
    resume: (hash: string) => Promise<void>
    remove: (hash: string, deleteFiles: boolean) => Promise<void>
    openPath: (path: string) => Promise<void>
  }
  browser: {
    open: (url: string) => Promise<void>
    close: () => Promise<void>
    /** Switches the embedded browser to an open site tab. */
    activateTab: (id: string) => Promise<void>
    /** Closes one site tab; closing the last one leaves the browser. */
    closeTab: (id: string) => Promise<void>
    /** Applies a new tab order after a drag, and saves it for next launch. */
    reorderTabs: (ids: string[]) => Promise<void>
    setBounds: (rect: Rect) => void
    setVisible: (visible: boolean) => void
    back: () => void
    forward: () => void
    reload: () => void
    stop: () => void
    openExternal: (url: string) => Promise<void>
    getState: () => Promise<BrowserState | null>
    onState: (callback: (state: BrowserState | null) => void) => () => void
  }
  app: {
    version: () => Promise<string>
    platform: string
    copyText: (text: string) => Promise<void>
    onNotify: (callback: (message: string) => void) => () => void
  }
}
