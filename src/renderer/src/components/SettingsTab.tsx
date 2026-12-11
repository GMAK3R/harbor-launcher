import { useEffect, useState } from 'react'
import { FolderOpen, Waves } from 'lucide-react'
import type { QbConnectionSettings, QbTestResult, Settings } from '@shared/types'
import { getErrorMessage } from '../lib/errors'

interface Props {
  settings: Settings | null
  onSaved: (settings: Settings) => void
  notify: (message: string) => void
  version: string
}

export default function SettingsTab({ settings, onSaved, notify, version }: Props) {
  const [form, setForm] = useState<Settings | null>(settings)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<QbTestResult | null>(null)
  const [dataFolder, setDataFolder] = useState('')

  useEffect(() => {
    setForm(settings)
  }, [settings])

  useEffect(() => {
    window.api.settings.dataFolder().then(setDataFolder)
  }, [])

  const updateQb = (key: keyof QbConnectionSettings, value: string): void => {
    if (!form) return
    setForm({ ...form, qbittorrent: { ...form.qbittorrent, [key]: value } })
    setTestResult(null)
  }

  const save = async (): Promise<void> => {
    if (!form) return
    setSaving(true)
    try {
      const saved = await window.api.settings.save(form)
      onSaved(saved)
      notify('Settings saved.')
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const test = async (): Promise<void> => {
    if (!form) return
    setTesting(true)
    setTestResult(null)
    try {
      setTestResult(await window.api.qb.test(form.qbittorrent))
    } catch (error) {
      setTestResult({ ok: false, error: getErrorMessage(error) })
    } finally {
      setTesting(false)
    }
  }

  if (!form) {
    return (
      <section className="page">
        <header className="page-header">
          <div>
            <h1>Settings</h1>
          </div>
        </header>
      </section>
    )
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="page-subtitle">Connection, appearance, and where your data lives.</p>
        </div>
        <button className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </header>

      <div className="settings-stack">
        <div className="card">
          <h2>qBittorrent</h2>
          <p className="card-sub">
            Harbor uses the qBittorrent Web API for live progress and sending links. Enable it in
            qBittorrent → Tools → Options → Web UI.
          </p>

          <div className="field">
            <label htmlFor="qb-url">Web UI URL</label>
            <input
              id="qb-url"
              className="input"
              placeholder="http://127.0.0.1:8080"
              value={form.qbittorrent.url}
              onChange={(event) => updateQb('url', event.target.value)}
              spellCheck={false}
            />
          </div>

          <div className="card-row">
            <div className="field">
              <label htmlFor="qb-user">Username</label>
              <input
                id="qb-user"
                className="input"
                value={form.qbittorrent.username}
                onChange={(event) => updateQb('username', event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="qb-pass">Password</label>
              <input
                id="qb-pass"
                className="input"
                type="password"
                value={form.qbittorrent.password}
                onChange={(event) => updateQb('password', event.target.value)}
              />
            </div>
          </div>

          <div className="form-actions">
            <button
              className="btn btn-ghost"
              onClick={test}
              disabled={testing || !form.qbittorrent.url.trim()}
            >
              {testing ? 'Testing…' : 'Test connection'}
            </button>
            {testResult && (
              <span className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
                {testResult.ok
                  ? `Connected — qBittorrent ${testResult.version}`
                  : testResult.error}
              </span>
            )}
          </div>
        </div>

        <div className="card">
          <h2>Appearance</h2>
          <p className="card-sub">Site icons match Discord profile circles at the default size.</p>
          <div className="size-preview-row">
            <div
              className="size-preview"
              style={{ width: form.iconSize, height: form.iconSize }}
            >
              <Waves size={Math.round(form.iconSize / 2.6)} />
            </div>
            <div className="field slider-field">
              <label htmlFor="icon-size">Icon size — {form.iconSize}px</label>
              <input
                id="icon-size"
                type="range"
                min={48}
                max={96}
                step={8}
                value={form.iconSize}
                onChange={(event) =>
                  setForm({ ...form, iconSize: Number(event.target.value) })
                }
              />
            </div>
          </div>

          <label className="checkbox-row theme-check">
            <input
              type="checkbox"
              checked={form.darkSites}
              onChange={(event) => setForm({ ...form, darkSites: event.target.checked })}
            />
            <span>
              Dark theme for embedded sites
              <span className="hint">
                Recolors web pages to match Harbor. Applies as soon as settings are saved.
              </span>
            </span>
          </label>
        </div>

        <div className="card">
          <h2>Privacy</h2>
          <p className="card-sub">
            Harbor blocks ads and trackers on embedded sites with EasyList, EasyPrivacy, and
            uBlock-style filters — the same open filter ecosystem Brave builds on.
          </p>
          <label className="checkbox-row setting-check">
            <input
              type="checkbox"
              checked={form.blockAds}
              onChange={(event) => setForm({ ...form, blockAds: event.target.checked })}
            />
            <span>
              Block ads and trackers on embedded sites
              <span className="hint">
                Applies as soon as settings are saved; reload an open site to clear what already
                loaded.
              </span>
            </span>
          </label>
        </div>

        <div className="card">
          <h2>Data</h2>
          <p className="card-sub">
            Settings, site icons, and library entries are stored locally as plain JSON.
          </p>
          <div className="path-box">{dataFolder || '…'}</div>
          <div className="form-actions">
            <button
              className="btn btn-ghost"
              onClick={() => window.api.settings.openDataFolder()}
            >
              <FolderOpen size={15} /> Open data folder
            </button>
          </div>
        </div>

        <div className="card">
          <h2>About</h2>
          <p className="card-sub">
            Harbor is a general-purpose launcher: a game library, a site shortcut manager, and a
            qBittorrent remote. It ships with no site presets and no content.
          </p>
          <div className="about-line">
            <span>Version</span>
            <span>{version}</span>
          </div>
          <div className="about-line">
            <span>Releases</span>
            <span>Notes only — build from source</span>
          </div>
        </div>
      </div>
    </section>
  )
}
