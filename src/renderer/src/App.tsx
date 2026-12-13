import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import Sidebar, { type Tab } from './components/Sidebar'
import SitesTab from './components/SitesTab'
import LibraryTab from './components/LibraryTab'
import ThemesTab from './components/ThemesTab'
import DownloadsTab from './components/DownloadsTab'
import SettingsTab from './components/SettingsTab'
import type {
  LibraryFilter,
  LibrarySort,
  QbSnapshot,
  Settings,
  ThemeState
} from '@shared/types'
import { discordPaletteStyle, hexToRgba, lightenHex, readableInk } from './lib/colors'

export default function App() {
  const [tab, setTab] = useState<Tab>('sites')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [snapshot, setSnapshot] = useState<QbSnapshot | null>(null)
  const [version, setVersion] = useState('0.1.0')
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null)
  // Kept here so leaving the Sites tab and coming back returns to the page you
  // were on instead of resetting to the grid.
  const [sitesBrowserOpen, setSitesBrowserOpen] = useState(false)
  const [theme, setTheme] = useState<ThemeState | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)

  const notify = useCallback((message: string) => {
    setToast({ id: Date.now(), message })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    window.api.settings.get().then(setSettings)
    window.api.app.version().then(setVersion)
    return window.api.app.onNotify(notify)
  }, [notify])

  // The idle Discord card follows the sidebar page you are on.
  useEffect(() => {
    void window.api.discord.setBrowsing(tab)
  }, [tab])

  const applyTheme = useCallback((next: ThemeState) => {
    setTheme(next)
    setSettings((previous) => {
      if (!previous) return previous
      const { backgroundUrl: _backgroundUrl, ...themeSettings } = next
      return { ...previous, theme: themeSettings }
    })
  }, [])

  useEffect(() => {
    window.api.themes.get().then(applyTheme)
    return window.api.themes.onChanged(applyTheme)
  }, [applyTheme])

  useEffect(() => {
    let alive = true
    const poll = async (): Promise<void> => {
      try {
        const next = await window.api.qb.snapshot()
        if (alive) setSnapshot(next)
      } catch {
        // Keep the last known snapshot if the main process hiccups.
      }
    }
    void poll()
    const timer = window.setInterval(poll, 2500)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'sites') window.api.browser.setVisible(false)
  }, [tab])

  const handleLibraryViewChange = useCallback((filter: LibraryFilter, query: string) => {
    setSettings((previous) =>
      previous && (previous.libraryFilter !== filter || previous.libraryQuery !== query)
        ? { ...previous, libraryFilter: filter, libraryQuery: query }
        : previous
    )
    void window.api.settings.setLibraryView({ filter, query })
  }, [])

  const handleLibrarySortChange = useCallback((sort: LibrarySort) => {
    setSettings((previous) =>
      previous && previous.librarySort !== sort ? { ...previous, librarySort: sort } : previous
    )
    void window.api.settings.setLibrarySort(sort)
  }, [])

  const handleCardSizeChange = useCallback((size: number) => {
    setSettings((previous) =>
      previous && previous.libraryCardSize !== size
        ? { ...previous, libraryCardSize: size }
        : previous
    )
    void window.api.settings.setLibraryCardSize(size)
  }, [])

  const handleSidebarWidthChange = useCallback((width: number) => {
    setSettings((previous) =>
      previous && previous.sidebarWidth !== width ? { ...previous, sidebarWidth: width } : previous
    )
    void window.api.settings.setSidebarWidth(width)
  }, [])

  const palette = theme?.applyDiscordTheme ? theme.discordPalette : null
  const accentStyle = theme
    ? ({
        ...(palette ? discordPaletteStyle(palette) : null),
        '--accent': theme.accent,
        '--accent-soft': hexToRgba(theme.accent, 0.12),
        '--accent-2': lightenHex(theme.accent, 0.35),
        '--accent-ink': readableInk(theme.accent)
      } as CSSProperties)
    : undefined

  // A wallpaper the user picked always wins; a Discord theme's artwork is the fallback.
  const wallpaperUrl = theme?.backgroundUrl ?? theme?.discordArtworkUrl ?? null
  const wallpaperKind = theme?.backgroundUrl ? theme.backgroundKind : 'image'
  const wallpaperBlur = theme?.blur ?? 0
  const wallpaperDim = theme?.dim ?? 42

  return (
    <div className={`app ${wallpaperUrl ? 'with-wallpaper' : ''}`} style={accentStyle}>
      {wallpaperUrl && (
        <div className="wallpaper-layer" aria-hidden="true">
          {wallpaperKind === 'web' ? (
            <iframe
              key={wallpaperUrl}
              className="wallpaper-media wallpaper-web"
              src={wallpaperUrl}
              title=""
              sandbox="allow-scripts allow-same-origin"
              allow="autoplay"
              tabIndex={-1}
              style={{ filter: `blur(${wallpaperBlur}px)` }}
            />
          ) : wallpaperKind === 'video' ? (
            <video
              key={wallpaperUrl}
              className="wallpaper-media"
              src={wallpaperUrl}
              autoPlay
              muted
              loop
              playsInline
              style={{ filter: `blur(${wallpaperBlur}px)` }}
            />
          ) : (
            <img
              className="wallpaper-media"
              src={wallpaperUrl}
              alt=""
              style={{ filter: `blur(${wallpaperBlur}px)` }}
            />
          )}
          <div className="wallpaper-dim" style={{ opacity: wallpaperDim / 100 }} />
        </div>
      )}

      <Sidebar
        tab={tab}
        onChange={setTab}
        snapshot={snapshot}
        showQbStatus={settings?.showQbStatus ?? false}
        version={version}
        width={settings?.sidebarWidth ?? 228}
        onWidthChange={handleSidebarWidthChange}
        order={settings?.sidebarOrder ?? ['sites', 'library', 'themes', 'downloads', 'settings']}
        onOrderChange={(order) => {
          setSettings((previous) => (previous ? { ...previous, sidebarOrder: order } : previous))
          void window.api.settings.setSidebarOrder(order)
        }}
      />

      <main className="content">
        {tab === 'sites' && (
          <SitesTab
            settings={settings}
            activeSiteId={activeSiteId}
            onActiveSiteChange={setActiveSiteId}
            browserOpen={sitesBrowserOpen}
            onBrowserOpenChange={setSitesBrowserOpen}
            notify={notify}
          />
        )}
        {tab === 'library' && (
          <LibraryTab
            notify={notify}
            hasSteamKey={Boolean(settings?.steamApiKey)}
            onOpenSettings={() => setTab('settings')}
            cardSize={settings?.libraryCardSize ?? 120}
            onCardSizeChange={handleCardSizeChange}
            initialFilter={settings?.libraryFilter ?? 'all'}
            initialQuery={settings?.libraryQuery ?? ''}
            initialSort={settings?.librarySort ?? 'default'}
            onViewChange={handleLibraryViewChange}
            onSortChange={handleLibrarySortChange}
          />
        )}
        {tab === 'themes' && <ThemesTab theme={theme} notify={notify} />}
        {tab === 'downloads' && (
          <DownloadsTab
            snapshot={snapshot}
            showQbStatus={settings?.showQbStatus ?? false}
            notify={notify}
            onGoToSettings={() => setTab('settings')}
          />
        )}
        {tab === 'settings' && (
          <SettingsTab
            settings={settings}
            onSaved={setSettings}
            notify={notify}
            version={version}
          />
        )}
      </main>

      {toast && (
        <div className="toast" key={toast.id}>
          {toast.message}
        </div>
      )}
    </div>
  )
}
