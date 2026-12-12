import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Download,
  ExternalLink,
  File,
  FolderOpen,
  Gauge,
  Loader2,
  Pause,
  Play,
  Plus,
  Trash2,
  X
} from 'lucide-react'
import type { DirectDownload, FdmInfo, QbSnapshot, Torrent } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import { formatBytes, formatEta, formatPercent, formatSpeed } from '../lib/format'
import { isComplete, isDownloading, isError, isPaused, torrentStateLabel } from '../lib/torrents'
import Modal from './Modal'

type Filter = 'all' | 'downloading' | 'completed'

interface Props {
  snapshot: QbSnapshot | null
  showQbStatus: boolean
  notify: (message: string) => void
  onGoToSettings: () => void
}

const DIRECT_STATE_LABELS: Record<DirectDownload['state'], string> = {
  downloading: 'Downloading',
  paused: 'Paused',
  completed: 'Completed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted'
}

function stateTone(torrent: Torrent): string {
  if (isError(torrent.state)) return 'error'
  if (isComplete(torrent)) return 'done'
  if (['downloading', 'stalledDL', 'metaDL', 'forcedDL', 'checkingDL'].includes(torrent.state)) {
    return 'active'
  }
  return ''
}

export default function DownloadsTab({ snapshot, showQbStatus, notify, onGoToSettings }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [magnetText, setMagnetText] = useState('')
  const [adding, setAdding] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Torrent | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)
  const [fdm, setFdm] = useState<FdmInfo | null>(null)
  const [fdmText, setFdmText] = useState('')
  const [sendingFdm, setSendingFdm] = useState(false)
  const [directDownloads, setDirectDownloads] = useState<DirectDownload[]>([])

  useEffect(() => {
    window.api.fdm
      .info()
      .then(setFdm)
      .catch(() => setFdm({ path: null, detectedPath: null }))
  }, [])

  useEffect(() => {
    let alive = true
    window.api.downloads.list().then((list) => {
      if (alive) setDirectDownloads(list)
    })
    const unsubscribe = window.api.downloads.onUpdated((list) => setDirectDownloads(list))
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  const torrents = snapshot?.torrents ?? []

  const downloadingCount = useMemo(() => torrents.filter((torrent) => isDownloading(torrent)).length, [torrents])
  const completedCount = useMemo(() => torrents.filter((torrent) => isComplete(torrent)).length, [torrents])

  const filtered = useMemo(() => {
    const list = [...torrents].sort((a, b) => b.addedOn - a.addedOn)
    if (filter === 'downloading') return list.filter((torrent) => isDownloading(torrent))
    if (filter === 'completed') return list.filter((torrent) => isComplete(torrent))
    return list
  }, [torrents, filter])

  const hasFinishedDirect = directDownloads.some(
    (download) => download.state !== 'downloading' && download.state !== 'paused'
  )

  const sendToFdm = async (): Promise<void> => {
    const links = fdmText
      .split(/\s+/)
      .map((value) => value.trim())
      .filter(Boolean)
    if (links.length === 0) return
    setSendingFdm(true)
    try {
      await window.api.fdm.add(links)
      setFdmText('')
      notify(
        `Sent ${links.length === 1 ? 'link' : `${links.length} links`} to Free Download Manager.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setSendingFdm(false)
    }
  }

  const openFdm = async (): Promise<void> => {
    try {
      await window.api.fdm.open()
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const pauseDirect = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.pause(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const resumeDirect = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.resume(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const cancelDirect = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.cancel(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const removeDirect = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.remove(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const clearFinishedDirect = async (): Promise<void> => {
    try {
      await window.api.downloads.clearFinished()
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openDirectFile = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.openFile(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openDirectFolder = async (id: string): Promise<void> => {
    try {
      await window.api.downloads.openFolder(id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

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
          <p className="page-subtitle">
            {showQbStatus
              ? 'Torrent progress from qBittorrent, direct links through Free Download Manager.'
              : 'Direct downloads through Free Download Manager.'}
          </p>
        </div>
        {showQbStatus && snapshot?.configured && (
          <span className="conn-chip">
            <span className={`status-dot ${snapshot.connected ? 'online' : 'offline'}`} />
            {snapshot.connected ? `qBittorrent ${snapshot.version ?? ''}` : 'qBittorrent offline'}
          </span>
        )}
      </header>

      <div className="card fdm-card">
        <div className="fdm-card-header">
          <div>
            <h2>Free Download Manager</h2>
            <p className="card-sub">
              Send direct HTTP, HTTPS, or FTP links to FDM. Progress stays in FDM&apos;s own
              window.
            </p>
          </div>
          {fdm?.path && (
            <button className="btn btn-ghost" onClick={openFdm}>
              <ExternalLink size={15} /> Open FDM
            </button>
          )}
        </div>

        {fdm === null ? (
          <span className="hint">Checking for Free Download Manager…</span>
        ) : fdm.path ? (
          <>
            <div className="fdm-row">
              <input
                className="input"
                placeholder="Paste a direct download link…"
                value={fdmText}
                onChange={(event) => setFdmText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void sendToFdm()
                }}
                disabled={sendingFdm}
                spellCheck={false}
              />
              <button
                className="btn btn-primary"
                onClick={sendToFdm}
                disabled={sendingFdm || !fdmText.trim()}
              >
                <Download size={16} /> {sendingFdm ? 'Sending…' : 'Send to FDM'}
              </button>
            </div>
            <div className="fdm-status" title={fdm.path}>
              Found: {fdm.path}
            </div>
          </>
        ) : (
          <div className="banner fdm-missing">
            <span>Free Download Manager wasn&apos;t found on this PC.</span>
            <button className="btn btn-ghost" onClick={onGoToSettings}>
              Set path in Settings
            </button>
          </div>
        )}
      </div>

      {showQbStatus && !snapshot && (
        <div className="empty-state">
          <Loader2 className="spin" size={26} />
          <p>Connecting to qBittorrent…</p>
        </div>
      )}

      {showQbStatus && snapshot && !snapshot.configured && (
        <div className="empty-state">
          <div className="empty-icon">
            <Gauge size={30} />
          </div>
          <h2>Connect qBittorrent</h2>
          <p>
            Harbor shows live progress by talking to qBittorrent&apos;s Web UI. Enable it under
            Tools → Options → Web UI, then enter your credentials in Settings → Advanced.
          </p>
          <button className="btn btn-primary" onClick={onGoToSettings}>
            Open settings
          </button>
        </div>
      )}

      {showQbStatus && snapshot && snapshot.configured && (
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

      <section className="direct-downloads">
        <div className="direct-section-header">
          <h2>Direct downloads</h2>
          {hasFinishedDirect && (
            <button className="link-btn muted" onClick={clearFinishedDirect}>
              Clear finished
            </button>
          )}
        </div>

        {directDownloads.length === 0 ? (
          <p className="hint direct-empty">No direct downloads this session.</p>
        ) : (
          <div className="direct-list">
            {directDownloads.map((download) => {
              const active =
                download.state === 'downloading' || download.state === 'paused'
              const knownSize = download.totalBytes > 0
              const percent = knownSize
                ? Math.min(100, (download.receivedBytes / download.totalBytes) * 100)
                : 0
              const tone =
                download.state === 'downloading'
                  ? 'active'
                  : download.state === 'completed'
                    ? 'done'
                    : download.state === 'paused'
                      ? ''
                      : 'error'

              return (
                <div className="direct-row" key={download.id}>
                  <div className="direct-icon">
                    <File size={18} />
                  </div>
                  <div className="direct-main">
                    <div className="direct-title-row">
                      <span className="direct-name" title={download.savePath || download.name}>
                        {download.name}
                      </span>
                      <span className={`state-chip ${tone}`}>
                        {DIRECT_STATE_LABELS[download.state]}
                      </span>
                    </div>
                    <div
                      className={`progress-track ${!knownSize && download.state === 'downloading' ? 'indeterminate' : ''}`}
                    >
                      <div
                        className="progress-fill"
                        style={{
                          width:
                            download.state === 'completed'
                              ? '100%'
                              : knownSize
                                ? `${percent}%`
                                : undefined
                        }}
                      />
                    </div>
                    <div className="torrent-meta">
                      <span>
                        {download.state === 'completed'
                          ? '100%'
                          : knownSize
                            ? formatPercent(download.receivedBytes / download.totalBytes)
                            : formatBytes(download.receivedBytes)}
                      </span>
                      <span>
                        {formatBytes(download.receivedBytes)}
                        {knownSize ? ` / ${formatBytes(download.totalBytes)}` : ''}
                      </span>
                      {download.state === 'downloading' && (
                        <span className="down">
                          <ArrowDown size={12} />
                          {formatSpeed(download.speed)}
                        </span>
                      )}
                      {download.state === 'downloading' &&
                        knownSize &&
                        download.speed > 0 &&
                        download.receivedBytes < download.totalBytes && (
                          <span>
                            ETA{' '}
                            {formatEta(
                              (download.totalBytes - download.receivedBytes) / download.speed
                            )}
                          </span>
                        )}
                    </div>
                  </div>
                  <div className="direct-actions">
                    {download.state === 'downloading' && (
                      <button
                        className="icon-btn"
                        onClick={() => pauseDirect(download.id)}
                        title="Pause"
                      >
                        <Pause size={15} />
                      </button>
                    )}
                    {download.state === 'paused' && (
                      <button
                        className="icon-btn"
                        onClick={() => resumeDirect(download.id)}
                        title="Resume"
                      >
                        <Play size={15} />
                      </button>
                    )}
                    {active && (
                      <button
                        className="icon-btn danger"
                        onClick={() => cancelDirect(download.id)}
                        title="Cancel"
                      >
                        <X size={15} />
                      </button>
                    )}
                    {download.state === 'completed' && (
                      <button
                        className="icon-btn"
                        onClick={() => openDirectFile(download.id)}
                        title="Open file"
                      >
                        <ExternalLink size={15} />
                      </button>
                    )}
                    {!active && (
                      <button
                        className="icon-btn"
                        onClick={() => openDirectFolder(download.id)}
                        title="Show in folder"
                      >
                        <FolderOpen size={15} />
                      </button>
                    )}
                    {!active && (
                      <button
                        className="icon-btn danger"
                        onClick={() => removeDirect(download.id)}
                        title="Remove from list"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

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
