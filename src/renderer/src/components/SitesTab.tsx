import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Globe2,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  X
} from 'lucide-react'
import type { BrowserState, Settings, Site } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import SiteDialog from './SiteDialog'

interface Props {
  settings: Settings | null
  activeSiteId: string | null
  onActiveSiteChange: (id: string | null) => void
  notify: (message: string) => void
}

export default function SitesTab({ settings, activeSiteId, onActiveSiteChange, notify }: Props) {
  const [sites, setSites] = useState<Site[]>([])
  const [loaded, setLoaded] = useState(false)
  const [dialog, setDialog] = useState<{ site?: Site } | null>(null)
  const [menu, setMenu] = useState<{ site: Site; x: number; y: number } | null>(null)
  const [removeTarget, setRemoveTarget] = useState<Site | null>(null)
  const [refreshingIcons, setRefreshingIcons] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null)
  const dragStateRef = useRef<{
    id: string
    startX: number
    startY: number
    active: boolean
  } | null>(null)
  const dropTargetRef = useRef<{ id: string; after: boolean } | null>(null)
  const suppressClick = useRef(false)
  const sitesRef = useRef(sites)
  sitesRef.current = sites
  const [browserState, setBrowserState] = useState<BrowserState | null>(null)
  const [address, setAddress] = useState('')
  const viewportRef = useRef<HTMLDivElement>(null)
  const pendingUrlRef = useRef<string | null>(null)
  const iconSize = settings?.iconSize ?? 64

  const reload = useCallback(async (): Promise<void> => {
    setSites(await window.api.sites.list())
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload().catch((error) => notify(getErrorMessage(error)))
  }, [reload, notify])

  useEffect(() => window.api.browser.onState(setBrowserState), [])

  useEffect(() => {
    setAddress(browserState?.url ?? '')
  }, [browserState?.url])

  useEffect(() => {
    window.api.browser.getState().then(setBrowserState)
  }, [])

  useEffect(() => {
    return () => window.api.browser.setVisible(false)
  }, [])

  const activeSite = sites.find((site) => site.id === activeSiteId) ?? null

  useEffect(() => {
    if (loaded && activeSiteId && !sites.some((site) => site.id === activeSiteId)) {
      void window.api.browser.close()
      onActiveSiteChange(null)
    }
  }, [loaded, sites, activeSiteId, onActiveSiteChange])

  useLayoutEffect(() => {
    if (!activeSite) return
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
  }, [activeSite?.id, notify])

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
    window.api.browser.setVisible(!dialog)
  }, [dialog, activeSite])

  const handleClose = async (): Promise<void> => {
    await window.api.browser.close()
    onActiveSiteChange(null)
    setBrowserState(null)
  }

  const openRequestedSite = (site: Site): void => {
    // A drag that ends over the tile must not also open it.
    if (suppressClick.current) return
    pendingUrlRef.current = site.url
    onActiveSiteChange(site.id)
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

  const reorderSites = useCallback(
    async (id: string, targetId: string, after: boolean): Promise<void> => {
      const list = sitesRef.current
      const moved = list.find((entry) => entry.id === id)
      if (!moved) return
      const rest = list.filter((entry) => entry.id !== id)
      const targetIndex = rest.findIndex((entry) => entry.id === targetId)
      if (targetIndex < 0) return

      const next = [...rest]
      next.splice(targetIndex + (after ? 1 : 0), 0, moved)
      setSites(next)
      try {
        setSites(await window.api.sites.reorder(next.map((entry) => entry.id)))
      } catch (error) {
        notify(getErrorMessage(error))
        void reload()
      }
    },
    [notify, reload]
  )

  useEffect(() => {
    const onPointerMove = (event: PointerEvent): void => {
      const state = dragStateRef.current
      if (!state) return
      if (!state.active) {
        if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 6) return
        state.active = true
        suppressClick.current = true
        setDragId(state.id)
      }

      const element = document.elementFromPoint(event.clientX, event.clientY)
      const tile = element?.closest<HTMLElement>('.site-tile') ?? null
      const targetId = tile?.dataset.siteId
      if (!tile || !targetId || targetId === state.id) {
        dropTargetRef.current = null
        setDropTarget(null)
        return
      }
      const rect = tile.getBoundingClientRect()
      const after = event.clientX > rect.left + rect.width / 2
      if (dropTargetRef.current?.id !== targetId || dropTargetRef.current.after !== after) {
        dropTargetRef.current = { id: targetId, after }
        setDropTarget(dropTargetRef.current)
      }
    }

    const finish = (): void => {
      const state = dragStateRef.current
      dragStateRef.current = null
      const target = dropTargetRef.current
      dropTargetRef.current = null
      setDragId(null)
      setDropTarget(null)
      if (!state?.active) return
      // Let the click that follows pointerup pass the guard, then clear it.
      window.setTimeout(() => {
        suppressClick.current = false
      }, 40)
      if (target) void reorderSites(state.id, target.id, target.after)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
  }, [reorderSites])

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, site: Site): void => {
    if (event.button !== 0 || sitesRef.current.length < 2) return
    dragStateRef.current = {
      id: site.id,
      startX: event.clientX,
      startY: event.clientY,
      active: false
    }
  }

  const buildSiteMenu = (site: Site): ContextMenuItem[] => [
    { label: 'Open', icon: <Globe2 size={15} />, onClick: () => openRequestedSite(site) },
    {
      label: 'Open in default browser',
      icon: <ExternalLink size={15} />,
      onClick: () => {
        window.api.browser.openExternal(site.url).catch((error) => notify(getErrorMessage(error)))
      }
    },
    { separator: true },
    { label: 'Edit site…', icon: <Pencil size={15} />, onClick: () => setDialog({ site }) },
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
      setSites(next)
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

  return (
    <section className={`page sites-page ${activeSite ? 'browser-open' : ''}`}>
      {!activeSite && (
        <header className="page-header">
          <div>
            <h1>Sites</h1>
            <p className="page-subtitle">Pin your favorite places. Icons are yours to customize.</p>
          </div>
          <div className="header-actions">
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

      {activeSite ? (
        <div className="browser-shell">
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
          {sites.map((site) => (
            <div
              className={`site-tile ${menu?.site.id === site.id ? 'menu-open' : ''} ${
                sites.length > 1 ? 'sortable' : ''
              } ${dragId === site.id ? 'dragging' : ''} ${
                dropTarget?.id === site.id
                  ? dropTarget.after
                    ? 'drop-after'
                    : 'drop-before'
                  : ''
              }`}
              key={site.id}
              data-site-id={site.id}
              onPointerDown={(event) => beginDrag(event, site)}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenu({ site, x: event.clientX, y: event.clientY })
              }}
            >
              <button
                className="site-avatar"
                style={{ width: iconSize, height: iconSize }}
                onClick={() => openRequestedSite(site)}
                onKeyDown={(event) => {
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault()
                    const rect = event.currentTarget.getBoundingClientRect()
                    setMenu({ site, x: rect.left + rect.width / 2, y: rect.bottom })
                  }
                }}
                title={site.url}
              >
                {site.icon ? (
                  <img src={site.icon} alt={site.name} draggable={false} />
                ) : (
                  <span className="site-initial">{site.name.slice(0, 1).toUpperCase()}</span>
                )}
              </button>
              <div className="site-meta">
                <button className="site-name" onClick={() => openRequestedSite(site)}>
                  {site.name}
                </button>
              </div>
            </div>
          ))}

          <div className="site-tile">
            <button
              className="site-avatar add-avatar"
              style={{ width: iconSize, height: iconSize }}
              onClick={() => setDialog({})}
              title="Add site"
            >
              <Plus size={Math.max(20, Math.round(iconSize / 2.6))} />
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

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.site.name}
          items={buildSiteMenu(menu.site)}
          onClose={() => setMenu(null)}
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
