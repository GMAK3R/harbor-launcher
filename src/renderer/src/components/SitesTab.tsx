import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  FolderMinus,
  FolderOpen,
  Globe2,
  LayoutGrid,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  X
} from 'lucide-react'
import type {
  BrowserState,
  BrowserTabInfo,
  FolderSnapshot,
  Settings,
  Site,
  SiteFolder,
  SiteIconShape
} from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import SiteDialog from './SiteDialog'
import SiteFolderDialog from './SiteFolderDialog'

interface Props {
  settings: Settings | null
  activeSiteId: string | null
  onActiveSiteChange: (id: string | null) => void
  /** Whether the embedded browser (or the site grid) was last on screen. */
  browserOpen: boolean
  onBrowserOpenChange: (open: boolean) => void
  notify: (message: string) => void
}

type Slot =
  | { kind: 'site'; key: string; site: Site }
  | { kind: 'folder'; key: string; folder: SiteFolder; members: Site[] }

type Hover =
  | { kind: 'merge-site' | 'merge-folder'; key: string; id: string }
  | { kind: 'before' | 'after'; key: string }

interface DragState {
  kind: 'site' | 'folder'
  id: string
  key: string
  startX: number
  startY: number
  active: boolean
}

function siteSlotKey(site: Site): string {
  return `site:${site.id}`
}

function folderSlotKey(folderId: string): string {
  return `folder:${folderId}`
}

function flattenSlots(list: Slot[]): Site[] {
  return list.flatMap((slot) => (slot.kind === 'site' ? [slot.site] : slot.members))
}

export default function SitesTab({
  settings,
  activeSiteId,
  onActiveSiteChange,
  browserOpen,
  onBrowserOpenChange,
  notify
}: Props) {
  const setBrowserOpen = onBrowserOpenChange
  const [sites, setSites] = useState<Site[]>([])
  const [folders, setFolders] = useState<SiteFolder[]>([])
  const [loaded, setLoaded] = useState(false)
  const [dialog, setDialog] = useState<{ site?: Site } | null>(null)
  const [folderDialog, setFolderDialog] = useState<{ id: string; focusName?: boolean } | null>(null)
  const [menu, setMenu] = useState<{ site: Site; x: number; y: number } | null>(null)
  const [folderMenu, setFolderMenu] = useState<{
    folder: SiteFolder
    x: number
    y: number
  } | null>(null)
  const [removeTarget, setRemoveTarget] = useState<Site | null>(null)
  const [refreshingIcons, setRefreshingIcons] = useState(false)
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const dragStateRef = useRef<DragState | null>(null)
  const hoverRef = useRef<Hover | null>(null)
  const suppressClick = useRef(false)
  const sitesRef = useRef(sites)
  sitesRef.current = sites
  const foldersRef = useRef(folders)
  foldersRef.current = folders
  const [browserState, setBrowserState] = useState<BrowserState | null>(null)
  const [dragTabId, setDragTabId] = useState<string | null>(null)
  // Insertion slot for a dragged tab, measured against the strip without it.
  const [tabInsertAt, setTabInsertAt] = useState<number | null>(null)
  const dragTabIdRef = useRef<string | null>(null)
  const tabStripRef = useRef<HTMLDivElement | null>(null)
  const dragEndedAt = useRef(0)
  const [address, setAddress] = useState('')
  const viewportRef = useRef<HTMLDivElement>(null)
  const pendingUrlRef = useRef<string | null>(null)
  const iconSize = settings?.iconSize ?? 64
  const iconShape: SiteIconShape = settings?.siteIconShape ?? 'circle'
  // Box art keeps the icon size as its height and narrows to a 2:3 cover.
  const avatarWidth = iconShape === 'boxart' ? Math.round(iconSize * (2 / 3)) : iconSize
  const avatarStyle: CSSProperties = {
    width: avatarWidth,
    height: iconSize,
    borderRadius:
      iconShape === 'circle'
        ? '50%'
        : iconShape === 'rounded'
          ? Math.round(iconSize * 0.3)
          : Math.round(iconSize * 0.1)
  }

  const reload = useCallback(async (): Promise<void> => {
    const [nextSites, nextFolders] = await Promise.all([
      window.api.sites.list(),
      window.api.sites.folders()
    ])
    setSites(nextSites)
    setFolders(nextFolders)
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload().catch((error) => notify(getErrorMessage(error)))
  }, [reload, notify])

  useEffect(() => window.api.browser.onState(setBrowserState), [])

  useEffect(() => {
    setAddress(browserState?.url ?? '')
  }, [browserState?.url])

  // Switching tabs changes which saved site is on screen; keep the app's
  // selection in step so the chrome (icon, name, FDM routing) follows it.
  useEffect(() => {
    if (!browserOpen) return
    const siteId = browserState?.siteId ?? null
    if (siteId && siteId !== activeSiteId) onActiveSiteChange(siteId)
  }, [browserState?.siteId, activeSiteId, onActiveSiteChange, browserOpen])

  const [browserChecked, setBrowserChecked] = useState(false)

  useEffect(() => {
    window.api.browser.getState().then((state) => {
      setBrowserState(state)
      setBrowserChecked(true)
    })
  }, [])

  // Closing the last tab drops the browser entirely - go back to the site grid
  // instead of leaving an empty shell behind. Only judged once the live state
  // has arrived, so coming back to the tab is not mistaken for "no tabs".
  useEffect(() => {
    if (!browserChecked || browserState !== null) return
    setBrowserOpen(false)
    onActiveSiteChange(null)
  }, [browserChecked, browserState, onActiveSiteChange])

  useEffect(() => {
    return () => window.api.browser.setVisible(false)
  }, [])

  const activeSite = sites.find((site) => site.id === activeSiteId) ?? null
  const openFolder = folderDialog
    ? (folders.find((folder) => folder.id === folderDialog.id) ?? null)
    : null
  const openFolderMembers = openFolder
    ? sites.filter((site) => site.folderId === openFolder.id)
    : []

  useEffect(() => {
    if (loaded && activeSiteId && !sites.some((site) => site.id === activeSiteId)) {
      void window.api.browser.close()
      onActiveSiteChange(null)
    }
  }, [loaded, sites, activeSiteId, onActiveSiteChange])

  useEffect(() => {
    if (folderDialog && !folders.some((folder) => folder.id === folderDialog.id)) {
      setFolderDialog(null)
    }
  }, [folderDialog, folders])

  useLayoutEffect(() => {
    if (!activeSite || !browserOpen) return
    const viewport = viewportRef.current
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    window.api.browser.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })

    const requestedUrl = pendingUrlRef.current
    pendingUrlRef.current = null
    if (requestedUrl) {
      window.api.browser.open(requestedUrl).catch((error) => notify(getErrorMessage(error)))
      return
    }

    // Returning to this tab should keep the page the user navigated to.
    window.api.browser.getState().then((state) => {
      if (state) {
        setBrowserState(state)
        window.api.browser.setVisible(true)
      } else {
        window.api.browser.open(activeSite.url).catch((error) => notify(getErrorMessage(error)))
      }
    })
  }, [activeSite?.id, browserOpen, notify])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const observer = new ResizeObserver(() => {
      const rect = viewport.getBoundingClientRect()
      window.api.browser.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
    })
    observer.observe(viewport)
    const initial = viewport.getBoundingClientRect()
    window.api.browser.setBounds({ x: initial.x, y: initial.y, width: initial.width, height: initial.height })
    return () => observer.disconnect()
  }, [activeSite?.id])

  useEffect(() => {
    if (!activeSite) return
    window.api.browser.setVisible(!dialog && !folderDialog)
  }, [dialog, folderDialog, activeSite])

  const applySnapshot = useCallback((snapshot: FolderSnapshot): void => {
    setSites(snapshot.sites)
    setFolders(snapshot.folders)
  }, [])

  /** Grid slots: standalone sites, plus one folder tile at its first member. */
  const slots = useMemo<Slot[]>(() => {
    const membersByFolder = new Map<string, Site[]>()
    for (const site of sites) {
      if (!site.folderId) continue
      const list = membersByFolder.get(site.folderId)
      if (list) list.push(site)
      else membersByFolder.set(site.folderId, [site])
    }

    const renderedFolders = new Set<string>()
    const next: Slot[] = []
    for (const site of sites) {
      if (!site.folderId) {
        next.push({ kind: 'site', key: siteSlotKey(site), site })
        continue
      }
      if (renderedFolders.has(site.folderId)) continue
      renderedFolders.add(site.folderId)
      const folder = folders.find((entry) => entry.id === site.folderId)
      if (!folder) continue
      next.push({
        kind: 'folder',
        key: folderSlotKey(folder.id),
        folder,
        members: membersByFolder.get(folder.id) ?? [site]
      })
    }
    return next
  }, [sites, folders])

  const slotsRef = useRef<Slot[]>(slots)
  slotsRef.current = slots

  const clearHover = useCallback((): void => {
    if (!hoverRef.current) return
    hoverRef.current = null
    setHover(null)
  }, [])

  const setHoverState = (next: Hover): void => {
    const current = hoverRef.current
    if (current && current.kind === next.kind && current.key === next.key) {
      const currentId = 'id' in current ? current.id : null
      const nextId = 'id' in next ? next.id : null
      if (currentId === nextId) return
    }
    hoverRef.current = next
    setHover(next)
  }

  const handleClose = async (): Promise<void> => {
    await window.api.browser.close()
    onActiveSiteChange(null)
    setBrowserState(null)
  }

  const openRequestedSite = (site: Site): void => {
    // A drag that ends over the tile must not also open it.
    if (suppressClick.current) return
    setBrowserOpen(true)
    pendingUrlRef.current = site.url
    onActiveSiteChange(site.id)
  }

  // Leaves the browser for the site grid without closing any tabs, so the next
  // tile opens a new tab alongside the ones already running.
  const showSiteGrid = (): void => {
    setBrowserOpen(false)
    onActiveSiteChange(null)
    window.api.browser.setVisible(false)
  }

  const siteForTab = (tab: BrowserTabInfo | null): Site | null => {
    if (!tab) return null
    const byId = sites.find((site) => site.id === tab.siteId)
    if (byId) return byId
    try {
      const host = new URL(tab.url).hostname.toLowerCase().replace(/^www\./, '')
      return (
        sites.find((site) => {
          try {
            const siteHost = new URL(site.url).hostname.toLowerCase().replace(/^www\./, '')
            return siteHost === host || host.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${host}`)
          } catch {
            return false
          }
        }) ?? null
      )
    } catch {
      return null
    }
  }

  // Drag a tab anywhere along the strip to change the order; the main process
  // stores the new order and saves it for the next launch.
  const moveTab = (dragId: string, index: number): void => {
    const state = browserState
    if (!state) return
    const ids = state.tabs.map((tab) => tab.id)
    const from = ids.indexOf(dragId)
    if (from === -1) return
    ids.splice(from, 1)
    const to = Math.max(0, Math.min(ids.length, index))
    ids.splice(to, 0, dragId)
    if (ids.join('|') === state.tabs.map((tab) => tab.id).join('|')) return
    void window.api.browser.reorderTabs(ids)
  }

  const tabInsertIndexAt = (clientX: number): number => {
    const nodes = [...(tabStripRef.current?.querySelectorAll<HTMLElement>('.browser-tab') ?? [])]
    let index = 0
    for (const node of nodes) {
      if (node.dataset.tab === dragTabIdRef.current) continue
      const rect = node.getBoundingClientRect()
      if (clientX > rect.left + rect.width / 2) index += 1
    }
    return index
  }

  const clearTabDrag = (): void => {
    dragTabIdRef.current = null
    setDragTabId(null)
    setTabInsertAt(null)
  }

  // Re-opens the tab strip without touching the tabs themselves.
  const openTabsView = (): void => {
    const state = browserState
    if (!state || state.tabs.length === 0) return
    const target = state.tabs.find((tab) => tab.id === state.activeTabId) ?? state.tabs[0]
    const site = siteForTab(target)
    if (site) onActiveSiteChange(site.id)
    setBrowserOpen(true)
  }

  const openSiteFromFolder = (site: Site): void => {
    setFolderDialog(null)
    openRequestedSite(site)
  }

  const refreshIcon = async (site: Site): Promise<void> => {
    try {
      setSites(await window.api.sites.refreshIcon(site.id))
      notify(`Refreshed the icon for ${site.name}.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const refreshAllIcons = async (): Promise<void> => {
    setRefreshingIcons(true)
    try {
      setSites(await window.api.sites.refreshAllIcons())
      notify('Site icons refreshed from their sites.')
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setRefreshingIcons(false)
    }
  }

  const moveSlot = useCallback(
    async (dragSlotKey: string, targetSlotKey: string, after: boolean): Promise<void> => {
      const list = slotsRef.current
      const moved = list.find((slot) => slot.key === dragSlotKey)
      const rest = list.filter((slot) => slot.key !== dragSlotKey)
      const targetIndex = rest.findIndex((slot) => slot.key === targetSlotKey)
      if (!moved || targetIndex < 0) return

      const next = [...rest]
      next.splice(targetIndex + (after ? 1 : 0), 0, moved)
      setSites(flattenSlots(next))
      try {
        setSites(await window.api.sites.reorder(flattenSlots(next).map((site) => site.id)))
      } catch (error) {
        notify(getErrorMessage(error))
        void reload()
      }
    },
    [notify, reload]
  )

  const mergeSite = useCallback(
    async (siteId: string, targetSiteId: string): Promise<void> => {
      try {
        const target = sitesRef.current.find((site) => site.id === targetSiteId)
        const joinsExistingFolder = Boolean(target?.folderId)
        const snapshot = await window.api.sites.createFolder(siteId, targetSiteId)
        applySnapshot(snapshot)
        notify(
          joinsExistingFolder
            ? 'Added the site to the folder.'
            : 'Created a folder. Click it to open or rename it.'
        )
      } catch (error) {
        notify(getErrorMessage(error))
        void reload()
      }
    },
    [applySnapshot, notify, reload]
  )

  const mergeIntoFolder = useCallback(
    async (siteId: string, folderId: string): Promise<void> => {
      try {
        const folder = foldersRef.current.find((entry) => entry.id === folderId)
        const snapshot = await window.api.sites.addToFolder(folderId, siteId)
        applySnapshot(snapshot)
        notify(`Added the site to ${folder?.name ?? 'the folder'}.`)
      } catch (error) {
        notify(getErrorMessage(error))
        void reload()
      }
    },
    [applySnapshot, notify, reload]
  )

  const finishDrag = useCallback((): void => {
    const state = dragStateRef.current
    const target = hoverRef.current
    dragStateRef.current = null
    hoverRef.current = null
    setDragKey(null)
    setHover(null)
    if (!state?.active) return

    // Let the click that follows pointerup pass the guard, then clear it.
    window.setTimeout(() => {
      suppressClick.current = false
    }, 40)

    if (!target) return
    if (target.kind === 'merge-site') {
      if (state.kind === 'site') void mergeSite(state.id, target.id)
      return
    }
    if (target.kind === 'merge-folder') {
      if (state.kind === 'site') void mergeIntoFolder(state.id, target.id)
      return
    }
    void moveSlot(state.key, target.key, target.kind === 'after')
  }, [mergeIntoFolder, mergeSite, moveSlot])

  useEffect(() => {
    const onPointerMove = (event: PointerEvent): void => {
      const state = dragStateRef.current
      if (!state) return
      if (!state.active) {
        if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 6) return
        state.active = true
        suppressClick.current = true
        setDragKey(state.key)
      }

      const element = document.elementFromPoint(event.clientX, event.clientY)
      const tile = element?.closest<HTMLElement>('.site-tile') ?? null
      const slotKey = tile?.dataset.slotKey
      if (!tile || !slotKey || slotKey === state.key) {
        clearHover()
        return
      }

      const avatar = element?.closest('.site-avatar')
      if (avatar && tile.contains(avatar)) {
        if (state.kind === 'site' && tile.dataset.siteId) {
          setHoverState({ kind: 'merge-site', key: slotKey, id: tile.dataset.siteId })
          return
        }
        if (state.kind === 'site' && tile.dataset.folderId) {
          setHoverState({ kind: 'merge-folder', key: slotKey, id: tile.dataset.folderId })
          return
        }
      }

      const rect = tile.getBoundingClientRect()
      setHoverState({
        kind: event.clientX > rect.left + rect.width / 2 ? 'after' : 'before',
        key: slotKey
      })
    }

    const onPointerUp = (): void => finishDrag()

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    }
  }, [clearHover, finishDrag])

  const beginDrag = (
    event: ReactPointerEvent<HTMLElement>,
    kind: 'site' | 'folder',
    id: string,
    key: string
  ): void => {
    if (event.button !== 0 || slotsRef.current.length < 2) return
    dragStateRef.current = {
      kind,
      id,
      key,
      startX: event.clientX,
      startY: event.clientY,
      active: false
    }
  }

  const removeFromFolder = async (site: Site): Promise<void> => {
    try {
      const snapshot = await window.api.sites.removeFromFolder(site.id)
      applySnapshot(snapshot)
      notify(`Moved ${site.name} out of its folder.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const buildSiteMenu = (site: Site): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      { label: 'Open', icon: <Globe2 size={15} />, onClick: () => openRequestedSite(site) },
      {
        label: 'Open in default browser',
        icon: <ExternalLink size={15} />,
        onClick: () => {
          window.api.browser.openExternal(site.url).catch((error) => notify(getErrorMessage(error)))
        }
      },
      { separator: true },
      { label: 'Edit site…', icon: <Pencil size={15} />, onClick: () => setDialog({ site }) }
    ]

    if (site.folderId) {
      items.push({
        label: 'Remove from folder',
        icon: <FolderMinus size={15} />,
        onClick: () => void removeFromFolder(site)
      })
    }

    items.push(
      {
        label: 'Refresh icon',
        icon: <RotateCw size={15} />,
        onClick: () => void refreshIcon(site)
      },
      {
        label: 'Copy link',
        icon: <Link2 size={15} />,
        onClick: () => {
          window.api.app
            .copyText(site.url)
            .then(() => notify('Link copied to clipboard.'))
            .catch((error) => notify(getErrorMessage(error)))
        }
      },
      { separator: true },
      {
        label: 'Route downloads through FDM',
        icon: <Download size={15} />,
        checked: site.routeDownloadsToFdm === true,
        onClick: () => {
          void toggleFdmRouting(site)
        }
      },
      { separator: true },
      {
        label: 'Remove site…',
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => setRemoveTarget(site)
      }
    )

    return items
  }

  const buildFolderMenu = (folder: SiteFolder): ContextMenuItem[] => [
    {
      label: 'Open folder',
      icon: <FolderOpen size={15} />,
      onClick: () => setFolderDialog({ id: folder.id })
    },
    {
      label: 'Rename folder…',
      icon: <Pencil size={15} />,
      onClick: () => setFolderDialog({ id: folder.id, focusName: true })
    },
    { separator: true },
    {
      label: 'Ungroup folder',
      icon: <FolderMinus size={15} />,
      onClick: () => {
        window.api.sites
          .ungroupFolder(folder.id)
          .then((snapshot) => {
            applySnapshot(snapshot)
            notify(`Removed the ${folder.name} folder.`)
          })
          .catch((error) => notify(getErrorMessage(error)))
      }
    }
  ]

  const toggleFdmRouting = async (site: Site): Promise<void> => {
    const nextValue = site.routeDownloadsToFdm !== true
    try {
      const next = await window.api.sites.update(site.id, {
        name: site.name,
        url: site.url,
        routeDownloadsToFdm: nextValue
      })
      setSites(next)
      notify(`FDM routing ${nextValue ? 'enabled' : 'disabled'} for ${site.name}.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const confirmRemoveSite = async (): Promise<void> => {
    if (!removeTarget) return
    try {
      const next = await window.api.sites.remove(removeTarget.id)
      // Pruning happens in the same call, so read the folders afterwards.
      const nextFolders = await window.api.sites.folders()
      setSites(next)
      setFolders(nextFolders)
      notify(`Removed ${removeTarget.name}.`)
      if (removeTarget.id === activeSiteId) {
        await window.api.browser.close()
        onActiveSiteChange(null)
        setBrowserState(null)
      }
      setRemoveTarget(null)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const openAddress = (): void => {
    const value = address.trim()
    if (!value) return
    const url = /^https?:\/\//i.test(value) ? value : `https://${value}`
    window.api.browser.open(url).catch((error) => notify(getErrorMessage(error)))
  }

  const hoverClass = (key: string): string => {
    if (!hover || hover.key !== key) return ''
    if (hover.kind === 'merge-site' || hover.kind === 'merge-folder') return 'merge-target'
    return hover.kind === 'after' ? 'drop-after' : 'drop-before'
  }

  const miniBase = Math.min(iconSize, avatarWidth)
  const miniStyle: CSSProperties = {
    // Folder tiles show their sites as a small cluster of circles.
    ['--mini' as string]: `${Math.max(12, Math.round(miniBase * 0.31))}px`,
    ['--mini-gap' as string]: `${Math.max(2, Math.round(miniBase * 0.05))}px`,
    ['--mini-font' as string]: `${Math.max(8, Math.round(miniBase * 0.15))}px`,
    width: Math.round(miniBase * 0.78),
    height: Math.round(miniBase * 0.78)
  }

  const renderFolderMinis = (members: Site[]): JSX.Element[] => {
    const overflow = members.length > 4
    const shown = overflow ? members.slice(0, 3) : members
    const minis = shown.map((site) => (
      <span className="folder-mini" key={site.id} title={site.name}>
        {site.icon ? (
          <img src={site.icon} alt="" draggable={false} />
        ) : (
          <span className="folder-mini-initial">{site.name.slice(0, 1).toUpperCase()}</span>
        )}
      </span>
    ))
    if (overflow) {
      minis.push(
        <span className="folder-mini folder-more" key="more">
          +{members.length - 3}
        </span>
      )
    }
    return minis
  }

  const showBrowser = Boolean(activeSite) && browserOpen
  const openTabCount = browserState?.tabs.length ?? 0

  return (
    <section className={`page sites-page ${showBrowser ? 'browser-open' : ''}`}>
      {!showBrowser && (
        <header className="page-header">
          <div>
            <h1>Sites</h1>
            <p className="page-subtitle">Pin your favorite places. Icons are yours to customize.</p>
          </div>
          <div className="header-actions">
            {openTabCount > 0 && (
              <button className="btn btn-ghost" onClick={openTabsView}>
                <LayoutGrid size={16} /> Open tabs
                <span className="tab-count">{openTabCount}</span>
              </button>
            )}
            {sites.length > 0 && (
              <button
                className="btn btn-ghost"
                onClick={refreshAllIcons}
                disabled={refreshingIcons}
              >
                {refreshingIcons ? (
                  <Loader2 className="spin" size={16} />
                ) : (
                  <RotateCw size={16} />
                )}
                {refreshingIcons ? 'Refreshing…' : 'Refresh icons'}
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setDialog({})}>
              <Plus size={16} /> Add site
            </button>
          </div>
        </header>
      )}

      {showBrowser && activeSite ? (
        <div className="browser-shell">
          {browserState && browserState.tabs.length > 0 && (
            <div className="browser-tabs-row">
            <div
              className={`browser-tabs ${dragTabId ? 'nav-dragging' : ''}`}
              role="tablist"
              aria-label="Open sites"
              ref={tabStripRef}
              onDragEnter={(event) => {
                if (!dragTabIdRef.current) return
                event.preventDefault()
              }}
              onDragOver={(event) => {
                if (!dragTabIdRef.current) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setTabInsertAt(tabInsertIndexAt(event.clientX))
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                setTabInsertAt(null)
              }}
              onDrop={(event) => {
                const source = dragTabIdRef.current
                if (!source) return
                event.preventDefault()
                const index = tabInsertIndexAt(event.clientX)
                dragEndedAt.current = Date.now()
                clearTabDrag()
                moveTab(source, index)
              }}
            >
              {browserState.tabs.map((tab) => {
                const site = sites.find((entry) => entry.id === tab.siteId) ?? null
                const isActive = tab.id === browserState.activeTabId
                const label = tab.title || site?.name || tab.url || 'Tab'
                const visibleTabs = browserState.tabs.filter(
                  (entry) => entry.id !== dragTabId
                )
                const visibleIndex = visibleTabs.findIndex((entry) => entry.id === tab.id)
                const showBefore =
                  tabInsertAt !== null && dragTabId !== tab.id && tabInsertAt === visibleIndex
                const showAfter =
                  tabInsertAt !== null &&
                  dragTabId !== tab.id &&
                  tabInsertAt === visibleTabs.length &&
                  visibleIndex === visibleTabs.length - 1
                return (
                  <div
                    key={tab.id}
                    data-tab={tab.id}
                    className={`browser-tab ${isActive ? 'active' : ''} ${
                      dragTabId === tab.id ? 'dragging' : ''
                    } ${showBefore ? 'drop-before' : showAfter ? 'drop-after' : ''}`}
                    draggable
                    onDragStart={(event) => {
                      dragTabIdRef.current = tab.id
                      setDragTabId(tab.id)
                      setTabInsertAt(null)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', tab.id)
                    }}
                    onDragEnd={() => {
                      dragEndedAt.current = Date.now()
                      clearTabDrag()
                    }}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className="browser-tab-main"
                      onClick={() => {
                        // A drag should not also activate the tab it ended on.
                        if (Date.now() - dragEndedAt.current < 250) return
                        void window.api.browser.activateTab(tab.id)
                      }}
                      title={label}
                    >
                      {site?.icon ? (
                        <img className="browser-tab-icon" src={site.icon} alt="" />
                      ) : (
                        <Globe2 className="browser-tab-icon-fallback" size={12} />
                      )}
                      <span className="browser-tab-label">{label}</span>
                      {tab.loading && <Loader2 className="spin browser-tab-spinner" size={11} />}
                    </button>
                    <button
                      type="button"
                      className="browser-tab-close"
                      onClick={() => void window.api.browser.closeTab(tab.id)}
                      title="Close tab"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )
              })}
            </div>
            <button
              type="button"
              className="browser-tabs-home"
              onClick={showSiteGrid}
              title="Back to sites — open another site in a new tab"
            >
              <LayoutGrid size={13} />
              Sites
            </button>
            </div>
          )}

          <div className="browser-toolbar">
            <div className="browser-site">
              {activeSite.icon ? (
                <img className="browser-site-icon" src={activeSite.icon} alt="" />
              ) : (
                <span className="browser-site-fallback">
                  <Globe2 size={12} />
                </span>
              )}
              <span className="browser-site-name">{activeSite.name}</span>
            </div>

            <div className="browser-nav">
              <button
                className="icon-btn"
                onClick={() => window.api.browser.back()}
                disabled={!browserState?.canGoBack}
                title="Back"
              >
                <ArrowLeft size={16} />
              </button>
              <button
                className="icon-btn"
                onClick={() => window.api.browser.forward()}
                disabled={!browserState?.canGoForward}
                title="Forward"
              >
                <ArrowRight size={16} />
              </button>
              <button
                className="icon-btn"
                onClick={() =>
                  browserState?.loading ? window.api.browser.stop() : window.api.browser.reload()
                }
                title={browserState?.loading ? 'Stop' : 'Reload'}
              >
                {browserState?.loading ? <X size={15} /> : <RotateCw size={15} />}
              </button>
            </div>

            <input
              className="browser-address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') openAddress()
              }}
              spellCheck={false}
            />

            <div className="browser-actions">
              {browserState?.loading && <Loader2 className="spin" size={14} />}
              <button
                className="icon-btn"
                onClick={() =>
                  window.api.browser
                    .openExternal(browserState?.url ?? activeSite.url)
                    .catch((error) => notify(getErrorMessage(error)))
                }
                title="Open in default browser"
              >
                <ExternalLink size={15} />
              </button>
              <button className="icon-btn" onClick={handleClose} title="Close site">
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="browser-viewport" ref={viewportRef} />
        </div>
      ) : loaded && sites.length === 0 ? (
        <div className="empty-state">
          <button className="empty-add" onClick={() => setDialog({})} aria-label="Add site">
            <Plus size={22} />
          </button>
          <h2>No sites yet</h2>
          <p>
            Add a website and it becomes a tile here. Harbor opens it in its own panel — reviews,
            pages, and all.
          </p>
          <button className="btn btn-primary" onClick={() => setDialog({})}>
            <Plus size={16} /> Add your first site
          </button>
        </div>
      ) : (
        <div className="sites-grid">
          {slots.map((slot) =>
            slot.kind === 'site' ? (
              <div
                className={`site-tile ${menu?.site.id === slot.site.id ? 'menu-open' : ''} ${
                  slots.length > 1 ? 'sortable' : ''
                } ${dragKey === slot.key ? 'dragging' : ''} ${hoverClass(slot.key)}`}
                key={slot.key}
                data-site-id={slot.site.id}
                data-slot-key={slot.key}
                onPointerDown={(event) => beginDrag(event, 'site', slot.site.id, slot.key)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ site: slot.site, x: event.clientX, y: event.clientY })
                }}
              >
                <button
                  className={`site-avatar shape-${iconShape}`}
                  style={avatarStyle}
                  onClick={() => openRequestedSite(slot.site)}
                  onKeyDown={(event) => {
                    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                      event.preventDefault()
                      const rect = event.currentTarget.getBoundingClientRect()
                      setMenu({
                        site: slot.site,
                        x: rect.left + rect.width / 2,
                        y: rect.bottom
                      })
                    }
                  }}
                  title={slot.site.url}
                >
                  {slot.site.icon ? (
                    <img src={slot.site.icon} alt={slot.site.name} draggable={false} />
                  ) : (
                    <span className="site-initial">
                      {slot.site.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </button>
                <div className="site-meta">
                  <button className="site-name" onClick={() => openRequestedSite(slot.site)}>
                    {slot.site.name}
                  </button>
                </div>
              </div>
            ) : (
              <div
                className={`site-tile folder-tile ${
                  folderMenu?.folder.id === slot.folder.id ? 'menu-open' : ''
                } ${slots.length > 1 ? 'sortable' : ''} ${
                  dragKey === slot.key ? 'dragging' : ''
                } ${hoverClass(slot.key)}`}
                key={slot.key}
                data-folder-id={slot.folder.id}
                data-slot-key={slot.key}
                onPointerDown={(event) => beginDrag(event, 'folder', slot.folder.id, slot.key)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setFolderMenu({ folder: slot.folder, x: event.clientX, y: event.clientY })
                }}
              >
                <button
                  className={`site-avatar folder-avatar shape-${iconShape}`}
                  style={avatarStyle}
                  onClick={() => {
                    if (suppressClick.current) return
                    setFolderDialog({ id: slot.folder.id })
                  }}
                  title={`${slot.folder.name} — ${slot.members.length} sites`}
                >
                  <span className="folder-grid" style={miniStyle}>
                    {renderFolderMinis(slot.members)}
                  </span>
                </button>
                <div className="site-meta">
                  <button
                    className="site-name"
                    onClick={() => {
                      if (suppressClick.current) return
                      setFolderDialog({ id: slot.folder.id })
                    }}
                  >
                    {slot.folder.name}
                  </button>
                </div>
              </div>
            )
          )}

          <div className="site-tile">
            <button
              className={`site-avatar add-avatar shape-${iconShape}`}
              style={avatarStyle}
              onClick={() => setDialog({})}
              title="Add site"
            >
              <Plus size={Math.max(20, Math.round(miniBase / 2.6))} />
            </button>
            <div className="site-meta">
              <span className="site-name muted">Add site</span>
            </div>
          </div>
        </div>
      )}

      {dialog && (
        <SiteDialog
          site={dialog.site}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setSites(next)
            setDialog(null)
          }}
          notify={notify}
        />
      )}

      {openFolder && folderDialog && (
        <SiteFolderDialog
          folder={openFolder}
          members={openFolderMembers}
          autoFocusName={folderDialog.focusName}
          onClose={() => setFolderDialog(null)}
          onOpenSite={openSiteFromFolder}
          onSnapshot={applySnapshot}
          onFolders={setFolders}
          notify={notify}
        />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.site.name}
          items={buildSiteMenu(menu.site)}
          onClose={() => setMenu(null)}
        />
      )}

      {folderMenu && (
        <ContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          title={`${folderMenu.folder.name} · ${
            sites.filter((site) => site.folderId === folderMenu.folder.id).length
          } sites`}
          items={buildFolderMenu(folderMenu.folder)}
          onClose={() => setFolderMenu(null)}
        />
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Remove site"
          message={`Remove ${removeTarget.name} from your sites? Its icon will be deleted.`}
          confirmLabel="Remove"
          onConfirm={confirmRemoveSite}
          onClose={() => setRemoveTarget(null)}
        />
      )}
    </section>
  )
}
