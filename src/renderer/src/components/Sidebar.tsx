import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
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

const COLLAPSE_THRESHOLD = 150
const COLLAPSED_WIDTH = 76
const EXPANDED_MIN = 180
const MIN_WIDTH = 72
const MAX_WIDTH = 360

interface Props {
  tab: Tab
  onChange: (tab: Tab) => void
  snapshot: QbSnapshot | null
  version: string
  width: number
  onWidthChange: (width: number) => void
}

export default function Sidebar({
  tab,
  onChange,
  snapshot,
  version,
  width,
  onWidthChange
}: Props) {
  const [collapsed, setCollapsed] = useState(width < COLLAPSE_THRESHOLD)
  const lastExpandedWidth = useRef(width >= COLLAPSE_THRESHOLD ? width : 228)

  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', `${width}px`)
    setCollapsed(width < COLLAPSE_THRESHOLD)
    if (width >= COLLAPSE_THRESHOLD) lastExpandedWidth.current = width
  }, [width])

  useEffect(() => {
    return () => document.body.classList.remove('resizing-sidebar')
  }, [])

  const activeDownloads = snapshot?.torrents.filter((torrent) => isDownloading(torrent)).length ?? 0
  const statusClass = snapshot?.connected ? 'online' : snapshot?.configured ? 'offline' : ''
  const statusLabel = snapshot?.connected
    ? `qBittorrent ${snapshot.version ?? ''}`.trim()
    : snapshot?.configured
      ? 'qBittorrent offline'
      : 'qBittorrent not set up'

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startX = event.clientX
    const root = document.documentElement
    const startWidth =
      Number.parseFloat(getComputedStyle(root).getPropertyValue('--sidebar-width')) || width
    let current = startWidth
    let currentCollapsed = startWidth < COLLAPSE_THRESHOLD

    document.body.classList.add('resizing-sidebar')

    const finish = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      document.body.classList.remove('resizing-sidebar')

      const finalWidth = currentCollapsed ? COLLAPSED_WIDTH : Math.max(EXPANDED_MIN, current)
      root.style.setProperty('--sidebar-width', `${finalWidth}px`)
      setCollapsed(finalWidth < COLLAPSE_THRESHOLD)
      if (finalWidth >= COLLAPSE_THRESHOLD) lastExpandedWidth.current = finalWidth
      onWidthChange(finalWidth)
    }

    const onMove = (moveEvent: PointerEvent): void => {
      current = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + moveEvent.clientX - startX))
      root.style.setProperty('--sidebar-width', `${current}px`)
      const nextCollapsed = current < COLLAPSE_THRESHOLD
      if (nextCollapsed !== currentCollapsed) {
        currentCollapsed = nextCollapsed
        setCollapsed(nextCollapsed)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const toggleCollapsed = (): void => {
    const target = collapsed
      ? Math.max(EXPANDED_MIN, lastExpandedWidth.current)
      : COLLAPSED_WIDTH
    document.documentElement.style.setProperty('--sidebar-width', `${target}px`)
    setCollapsed(target < COLLAPSE_THRESHOLD)
    if (target >= COLLAPSE_THRESHOLD) lastExpandedWidth.current = target
    onWidthChange(target)
  }

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="brand" title="Harbor">
        <span className="brand-icon">
          <Waves size={19} strokeWidth={2.4} />
        </span>
        <span className="brand-name">Harbor</span>
      </div>

      <nav className="nav">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              className={`nav-item ${tab === item.id ? 'active' : ''}`}
              onClick={() => onChange(item.id)}
              title={item.label}
            >
              <Icon size={17} />
              <span className="nav-label">{item.label}</span>
              {item.id === 'downloads' && activeDownloads > 0 && (
                <span className="nav-badge">{activeDownloads}</span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        {snapshot?.configured && (
          <div className="status-line" title={snapshot?.error ?? statusLabel}>
            <span className={`status-dot ${statusClass}`} />
            <span className="status-label">{statusLabel}</span>
          </div>
        )}
        <span className="sidebar-version">Harbor v{version}</span>
      </div>

      <div
        className="sidebar-resizer"
        onPointerDown={startResize}
        onDoubleClick={toggleCollapsed}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        title="Drag to resize · double-click to collapse"
      />
    </aside>
  )
}
