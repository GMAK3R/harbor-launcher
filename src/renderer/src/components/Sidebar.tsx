import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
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
  showQbStatus: boolean
  version: string
  width: number
  onWidthChange: (width: number) => void
  /** Saved order of the destinations; dragging an item updates it. */
  order: string[]
  onOrderChange: (order: string[]) => void
}

export default function Sidebar({
  tab,
  onChange,
  snapshot,
  showQbStatus,
  version,
  width,
  onWidthChange,
  order,
  onOrderChange
}: Props) {
  const [collapsed, setCollapsed] = useState(width < COLLAPSE_THRESHOLD)
  const lastExpandedWidth = useRef(width >= COLLAPSE_THRESHOLD ? width : 228)
  const [dragId, setDragId] = useState<Tab | null>(null)
  // Where the dragged item would land, measured against the list without it.
  const [insertAt, setInsertAt] = useState<number | null>(null)
  const dragIdRef = useRef<Tab | null>(null)
  const navRef = useRef<HTMLElement | null>(null)
  const dragEndedAt = useRef(0)

  const orderedItems = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]))
    const result: NavItem[] = []
    for (const id of order) {
      const item = byId.get(id as Tab)
      if (item && !result.includes(item)) result.push(item)
    }
    for (const item of items) {
      if (!result.includes(item)) result.push(item)
    }
    return result
  }, [order])

  // Drag an item anywhere over the rail to move it: the nav itself is the drop
  // zone, so releasing in a gap or under the last item still lands somewhere.
  const navItemsWithoutDrag = (): HTMLElement[] => {
    const nodes = [...(navRef.current?.querySelectorAll<HTMLElement>('.nav-item') ?? [])]
    return nodes.filter((node) => node.dataset.tab !== dragIdRef.current)
  }

  const insertIndexAt = (clientY: number): number => {
    let index = 0
    for (const node of navItemsWithoutDrag()) {
      const rect = node.getBoundingClientRect()
      if (clientY > rect.top + rect.height / 2) index += 1
    }
    return index
  }

  const clearDrag = (): void => {
    dragIdRef.current = null
    setDragId(null)
    setInsertAt(null)
  }

  const moveItem = (source: Tab, index: number): void => {
    const ids = orderedItems.map((item) => item.id as string)
    const from = ids.indexOf(source)
    if (from === -1) return
    ids.splice(from, 1)
    const to = Math.max(0, Math.min(ids.length, index))
    ids.splice(to, 0, source)
    if (ids.join('|') === orderedItems.map((item) => item.id).join('|')) return
    onOrderChange(ids)
  }

  const visibleItems = useMemo(
    () => orderedItems.filter((item) => item.id !== dragId),
    [orderedItems, dragId]
  )

  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', `${width}px`)
    setCollapsed(width < COLLAPSE_THRESHOLD)
    if (width >= COLLAPSE_THRESHOLD) lastExpandedWidth.current = width
  }, [width])

  useEffect(() => {
    return () => document.body.classList.remove('resizing-sidebar')
  }, [])

  const activeDownloads = showQbStatus
    ? (snapshot?.torrents.filter((torrent) => isDownloading(torrent)).length ?? 0)
    : 0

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

      <nav
        className={`nav ${dragId ? 'nav-dragging' : ''}`}
        ref={navRef}
        onDragEnter={(event) => {
          if (!dragIdRef.current) return
          event.preventDefault()
        }}
        onDragOver={(event) => {
          if (!dragIdRef.current) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setInsertAt(insertIndexAt(event.clientY))
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
          setInsertAt(null)
        }}
        onDrop={(event) => {
          const source = dragIdRef.current
          if (!source) return
          event.preventDefault()
          const index = insertIndexAt(event.clientY)
          dragEndedAt.current = Date.now()
          clearDrag()
          moveItem(source, index)
        }}
      >
        {orderedItems.map((item) => {
          const Icon = item.icon
          const visibleIndex = visibleItems.findIndex((entry) => entry.id === item.id)
          const showBefore =
            insertAt !== null && dragId !== item.id && insertAt === visibleIndex
          const showAfter =
            insertAt !== null &&
            dragId !== item.id &&
            insertAt === visibleItems.length &&
            visibleIndex === visibleItems.length - 1
          return (
            <button
              key={item.id}
              data-tab={item.id}
              className={`nav-item ${tab === item.id ? 'active' : ''} ${
                dragId === item.id ? 'dragging' : ''
              } ${showBefore ? 'drop-before' : showAfter ? 'drop-after' : ''}`}
              draggable
              onDragStart={(event) => {
                dragIdRef.current = item.id
                setDragId(item.id)
                setInsertAt(null)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', item.id)
              }}
              onDragEnd={() => {
                dragEndedAt.current = Date.now()
                clearDrag()
              }}
              onClick={() => {
                // Finishing a drag should not also switch tabs.
                if (Date.now() - dragEndedAt.current < 250) return
                onChange(item.id)
              }}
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
