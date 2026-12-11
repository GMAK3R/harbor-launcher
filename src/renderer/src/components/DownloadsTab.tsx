import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Gauge,
  Loader2,
  Pause,
  Play,
  Plus,
  Trash2
} from 'lucide-react'
import type { QbSnapshot, Torrent } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import { formatBytes, formatEta, formatPercent, formatSpeed } from '../lib/format'
import { isComplete, isDownloading, isError, isPaused, torrentStateLabel } from '../lib/torrents'
import Modal from './Modal'

type Filter = 'all' | 'downloading' | 'completed'

interface Props {
  snapshot: QbSnapshot | null
  notify: (message: string) => void
  onGoToSettings: () => void
}

function stateTone(torrent: Torrent): string {
  if (isError(torrent.state)) return 'error'
  if (isComplete(torrent)) return 'done'
  if (['downloading', 'stalledDL', 'metaDL', 'forcedDL', 'checkingDL'].includes(torrent.state)) {
    return 'active'
  }
  return ''
}

export default function DownloadsTab({ snapshot, notify, onGoToSettings }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [magnetText, setMagnetText] = useState('')
  const [adding, setAdding] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Torrent | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)

  const torrents = snapshot?.torrents ?? []

  const downloadingCount = useMemo(() => torrents.filter((torrent) => isDownloading(torrent)).length, [torrents])
  const completedCount = useMemo(() => torrents.filter((torrent) => isComplete(torrent)).length, [torrents])

  const filtered = useMemo(() => {
    const list = [...torrents].sort((a, b) => b.addedOn - a.addedOn)
    if (filter === 'downloading') return list.filter((torrent) => isDownloading(torrent))
    if (filter === 'completed') return list.filter((torrent) => isComplete(torrent))
    return list
  }, [torrents, filter])

  const handleAdd = async (): Promise<void> => {
    const urls = magnetText
      .split(/\s+/)
      .map((value) => value.trim())
      .filter(Boolean)
    if (urls.length === 0) return
    setAdding(true)
    try {
      await window.api.qb.add(urls)
      setMagnetText('')
      notify('Link added to qBittorrent.')
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setAdding(false)
    }
  }

  const togglePause = async (torrent: Torrent): Promise<void> => {
    try {
      if (isPaused(torrent.state)) await window.api.qb.resume(torrent.hash)
      else await window.api.qb.pause(torrent.hash)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openFolder = async (torrent: Torrent): Promise<void> => {
    if (!torrent.savePath) return
    await window.api.qb.openPath(torrent.savePath)
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    try {
      await window.api.qb.remove(deleteTarget.hash, deleteFiles)
      notify(deleteFiles ? 'Torrent and files removed.' : 'Torrent removed.')
      setDeleteTarget(null)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Downloads</h1>
          <p className="page-subtitle">Live progress straight from qBittorrent.</p>
        </div>
        {snapshot?.configured && (
          <span className="conn-chip">
            <span className={`status-dot ${snapshot.connected ? 'online' : 'offline'}`} />
            {snapshot.connected ? `qBittorrent ${snapshot.version ?? ''}` : 'qBittorrent offline'}
          </span>
        )}
      </header>

      {!snapshot ? (
        <div className="empty-state">
          <Loader2 className="spin" size={26} />
          <p>Connecting to qBittorrent…</p>
        </div>
      ) : !snapshot.configured ? (
        <div className="empty-state">
          <div className="empty-icon">
            <Gauge size={30} />
          </div>
          <h2>Connect qBittorrent</h2>
          <p>
            Harbor shows live progress by talking to qBittorrent&apos;s Web UI. Enable it under
            Tools → Options → Web UI, then enter your credentials in Settings.
          </p>
          <button className="btn btn-primary" onClick={onGoToSettings}>
            Open settings
          </button>
        </div>
      ) : (
        <>
          {!snapshot.connected && (
            <div className="banner error">
              <span>{snapshot.error ?? 'Could not reach qBittorrent.'}</span>
              <button className="btn btn-ghost" onClick={onGoToSettings}>
                Check settings
              </button>
            </div>
          )}

          {snapshot.connected && (
            <div className="stats-row">
              <div className="stat-card">
                <span className="stat-label">Download</span>
                <span className="stat-value down">
                  <ArrowDown size={16} /> {formatSpeed(snapshot.dlSpeed)}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Upload</span>
                <span className="stat-value up">
                  <ArrowUp size={16} /> {formatSpeed(snapshot.upSpeed)}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Active</span>
                <span className="stat-value">
                  {downloadingCount} torrent{downloadingCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Completed</span>
                <span className="stat-value">
                  {completedCount} torrent{completedCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          )}

          <div className="add-magnet">
            <input
              className="input"
              placeholder="Paste a magnet link or .torrent URL…"
              value={magnetText}
              onChange={(event) => setMagnetText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleAdd()
              }}
              disabled={!snapshot.connected}
              spellCheck={false}
            />
            <button
              className="btn btn-primary"
              onClick={handleAdd}
              disabled={!snapshot.connected || adding || !magnetText.trim()}
            >
              <Plus size={16} /> {adding ? 'Adding…' : 'Add'}
            </button>
          </div>

          <div className="filter-row">
            <button
              className={`filter-chip ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              All <span>{torrents.length}</span>
            </button>
            <button
              className={`filter-chip ${filter === 'downloading' ? 'active' : ''}`}
              onClick={() => setFilter('downloading')}
            >
              Downloading <span>{downloadingCount}</span>
            </button>
            <button
              className={`filter-chip ${filter === 'completed' ? 'active' : ''}`}
              onClick={() => setFilter('completed')}
            >
              Completed <span>{completedCount}</span>
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-state compact">
              <p>
                {torrents.length === 0
                  ? 'No torrents yet. Paste a magnet link above to get started.'
                  : 'Nothing matches this filter.'}
              </p>
            </div>
          ) : (
            <div className="torrent-list">
              {filtered.map((torrent) => (
                <div className="torrent-row" key={torrent.hash}>
                  <div className="torrent-main">
                    <div className="torrent-title-row">
                      <span className="torrent-name" title={torrent.name}>
                        {torrent.name}
                      </span>
                      <span className={`state-chip ${stateTone(torrent)}`}>
                        {torrentStateLabel(torrent.state)}
                      </span>
                    </div>

                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.min(100, Math.max(0, torrent.progress * 100))}%` }}
                      />
                    </div>

                    <div className="torrent-meta">
                      <span>{formatPercent(torrent.progress)}</span>
                      <span>{formatBytes(torrent.size)}</span>
                      <span className="down">
                        <ArrowDown size={12} />
                        {formatSpeed(torrent.dlspeed)}
                      </span>
                      <span className="up">
                        <ArrowUp size={12} />
                        {formatSpeed(torrent.upspeed)}
                      </span>
                      <span>
                        {torrent.progress >= 1
                          ? `Ratio ${torrent.ratio.toFixed(2)}`
                          : `ETA ${formatEta(torrent.eta)}`}
                      </span>
                    </div>
                  </div>

                  <div className="torrent-actions">
                    <button
                      className="icon-btn"
                      onClick={() => togglePause(torrent)}
                      title={isPaused(torrent.state) ? 'Resume' : 'Pause'}
                    >
                      {isPaused(torrent.state) ? <Play size={15} /> : <Pause size={15} />}
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => openFolder(torrent)}
                      title="Open save folder"
                    >
                      <FolderOpen size={15} />
                    </button>
                    <button
                      className="icon-btn danger"
                      onClick={() => {
                        setDeleteTarget(torrent)
                        setDeleteFiles(false)
                      }}
                      title="Remove torrent"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {deleteTarget && (
        <Modal title="Remove torrent" onClose={() => setDeleteTarget(null)}>
          <p className="modal-text">
            Remove <strong>{deleteTarget.name}</strong> from qBittorrent?
          </p>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={deleteFiles}
              onChange={(event) => setDeleteFiles(event.target.checked)}
            />
            Also delete the downloaded files
          </label>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={confirmDelete}>
              Remove
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
