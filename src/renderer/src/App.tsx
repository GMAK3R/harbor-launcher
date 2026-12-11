import { useCallback, useEffect, useState } from 'react'
import Sidebar, { type Tab } from './components/Sidebar'
import SitesTab from './components/SitesTab'
import LibraryTab from './components/LibraryTab'
import DownloadsTab from './components/DownloadsTab'
import SettingsTab from './components/SettingsTab'
import type { QbSnapshot, Settings } from '@shared/types'

export default function App() {
  const [tab, setTab] = useState<Tab>('sites')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [snapshot, setSnapshot] = useState<QbSnapshot | null>(null)
  const [version, setVersion] = useState('0.1.0')
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null)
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

  return (
    <div className="app">
      <Sidebar tab={tab} onChange={setTab} snapshot={snapshot} version={version} />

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
