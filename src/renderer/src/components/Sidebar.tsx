import {
  Download,
  Gamepad2,
  Globe2,
  Palette,
  Settings as SettingsIcon,
  Waves,
  type LucideIcon
} from 'lucide-react'
import type { QbSnapshot } from '@shared/types'
import { isDownloading } from '../lib/torrents'

export type Tab = 'sites' | 'library' | 'themes' | 'downloads' | 'settings'

interface NavItem {
  id: Tab
  label: string
  icon: LucideIcon
}

const items: NavItem[] = [
  { id: 'sites', label: 'Sites', icon: Globe2 },
  { id: 'library', label: 'Library', icon: Gamepad2 },
  { id: 'themes', label: 'Themes', icon: Palette },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
]

interface Props {
  tab: Tab
  onChange: (tab: Tab) => void
  snapshot: QbSnapshot | null
  version: string
}

export default function Sidebar({ tab, onChange, snapshot, version }: Props) {
  const activeDownloads = snapshot?.torrents.filter((torrent) => isDownloading(torrent)).length ?? 0

  const statusClass = snapshot?.connected ? 'online' : snapshot?.configured ? 'offline' : ''
  const statusLabel = snapshot?.connected
    ? `qBittorrent ${snapshot.version ?? ''}`.trim()
    : snapshot?.configured
      ? 'qBittorrent offline'
      : 'qBittorrent not set up'

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-icon">
          <Waves size={19} strokeWidth={2.4} />
        </span>
        <span>Harbor</span>
      </div>

      <nav className="nav">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              className={`nav-item ${tab === item.id ? 'active' : ''}`}
              onClick={() => onChange(item.id)}
            >
              <Icon size={17} />
              <span>{item.label}</span>
              {item.id === 'downloads' && activeDownloads > 0 && (
                <span className="nav-badge">{activeDownloads}</span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="status-line" title={snapshot?.error ?? ''}>
          <span className={`status-dot ${statusClass}`} />
          <span className="status-label">{statusLabel}</span>
        </div>
        <span className="sidebar-version">Harbor v{version}</span>
      </div>
    </aside>
  )
}
