import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import Sidebar, { type Tab } from './components/Sidebar'
import SitesTab from './components/SitesTab'
import LibraryTab from './components/LibraryTab'
import ThemesTab from './components/ThemesTab'
import DownloadsTab from './components/DownloadsTab'
import SettingsTab from './components/SettingsTab'
import type { QbSnapshot, Settings, ThemeState } from '@shared/types'

function hexToRgba(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) return `rgba(45, 212, 191, ${alpha})`
  const value = Number.parseInt(match[1], 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function lightenHex(hex: string, amount: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) return '#38bdf8'
  const value = Number.parseInt(match[1], 16)
  const mix = (channel: number): number =>
    Math.round(channel + (255 - channel) * amount)
  const r = mix((value >> 16) & 255)
  const g = mix((value >> 8) & 255)
  const b = mix(value & 255)
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export default function App() {
  const [tab, setTab] = useState<Tab>('sites')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [snapshot, setSnapshot] = useState<QbSnapshot | null>(null)
  const [version, setVersion] = useState('0.1.0')
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null)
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

  const handleSidebarWidthChange = useCallback(
    (width: number) => {
      if (!settings || settings.sidebarWidth === width) return
      const next = { ...settings, sidebarWidth: width }
      setSettings(next)
      void window.api.settings.save(next)
    },
    [settings]
  )

  const accentStyle = theme
    ? ({
        '--accent': theme.accent,
        '--accent-soft': hexToRgba(theme.accent, 0.12),
        '--accent-2': lightenHex(theme.accent, 0.35)
      } as CSSProperties)
    : undefined

  return (
    <div className={`app ${theme?.backgroundUrl ? 'with-wallpaper' : ''}`} style={accentStyle}>
      {theme?.backgroundUrl && (
        <div className="wallpaper-layer" aria-hidden="true">
          {theme.backgroundKind === 'web' ? (
            <iframe
              key={theme.backgroundUrl}
              className="wallpaper-media wallpaper-web"
              src={theme.backgroundUrl}
              title=""
              sandbox="allow-scripts allow-same-origin"
              allow="autoplay"
              tabIndex={-1}
              style={{ filter: `blur(${theme.blur}px)` }}
            />
          ) : theme.backgroundKind === 'video' ? (
            <video
              key={theme.backgroundUrl}
              className="wallpaper-media"
              src={theme.backgroundUrl}
              autoPlay
              muted
              loop
              playsInline
              style={{ filter: `blur(${theme.blur}px)` }}
            />
          ) : (
            <img
              className="wallpaper-media"
              src={theme.backgroundUrl}
              alt=""
              style={{ filter: `blur(${theme.blur}px)` }}
            />
          )}
          <div className="wallpaper-dim" style={{ opacity: theme.dim / 100 }} />
        </div>
      )}

      <Sidebar
        tab={tab}
        onChange={setTab}
        snapshot={snapshot}
        version={version}
        width={settings?.sidebarWidth ?? 228}
        onWidthChange={handleSidebarWidthChange}
      />

      <main className="content">
        {tab === 'sites' && (
          <SitesTab
            settings={settings}
            activeSiteId={activeSiteId}
            onActiveSiteChange={setActiveSiteId}
            notify={notify}
          />
        )}
        {tab === 'library' && <LibraryTab notify={notify} />}
        {tab === 'themes' && <ThemesTab theme={theme} notify={notify} />}
        {tab === 'downloads' && (
          <DownloadsTab
            snapshot={snapshot}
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
