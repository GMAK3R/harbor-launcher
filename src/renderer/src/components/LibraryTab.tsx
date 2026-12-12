import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement
} from 'react'
import {
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Gamepad2,
  Globe2,
  LayoutGrid,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { Game, LibraryFilter } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import GameEditorDialog from './GameEditorDialog'
import StoreGameDialog from './StoreGameDialog'
import LibrarySearch from './LibrarySearch'
import GamePreviewDialog from './GamePreviewDialog'

interface Props {
  notify: (message: string) => void
  hasSteamKey?: boolean
  onOpenSettings?: () => void
  cardSize?: number
  onCardSizeChange?: (size: number) => void
  initialFilter?: StoreFilter
  initialQuery?: string
  onViewChange?: (filter: StoreFilter, query: string) => void
}

const INSTALLABLE_PAGE_SIZE = 60

type StoreFilter = LibraryFilter

function storeLabel(game: Game): string {
  if (game.source === 'steam') return 'Steam'
  if (game.source === 'epic') return 'Epic'
  if (game.source === 'xbox') return 'Xbox'
  if (game.source === 'launcher') return game.store ?? 'Other'
  return 'Exe'
}

export default function LibraryTab({
  notify,
  hasSteamKey = false,
  onOpenSettings,
  cardSize = 120,
  onCardSizeChange,
  initialFilter = 'all',
  initialQuery = '',
  onViewChange
}: Props) {
  const [games, setGames] = useState<Game[]>([])
  const [loaded, setLoaded] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Game | null>(null)
  const [storeDialogOpen, setStoreDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Game | null>(null)
  const [previewTarget, setPreviewTarget] = useState<Game | null>(null)
  const [menu, setMenu] = useState<{ game: Game; x: number; y: number } | null>(null)
  const [scanning, setScanning] = useState(false)
  const [showAllInstallable, setShowAllInstallable] = useState(false)
  const [storeFilter, setStoreFilter] = useState<StoreFilter>(initialFilter)
  const viewRef = useRef({ filter: initialFilter, query: initialQuery })
  const viewTimer = useRef<number | null>(null)
  const [artSize, setArtSize] = useState(cardSize)
  const artSizeTimer = useRef<number | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const artAttempted = useRef(new Set<string>())
  const [failedArt, setFailedArt] = useState<Record<string, string>>({})

  const reload = useCallback(async (): Promise<void> => {
    setGames(await window.api.games.list())
    setLoaded(true)
  }, [])

  useEffect(() => {
    let cancelled = false
    const pendingArt = (list: Game[]): number =>
      list.filter((game) => game.source === 'epic' && game.installed === false && !game.imageUrl)
        .length

    const load = async (): Promise<void> => {
      let list = await window.api.games.list()
      if (cancelled) return
      setGames(list)
      setLoaded(true)

      // Epic owned games get their art lazily from the store catalog. Each pass
      // resolves a batch; keep going while it is making progress so the wall of
      // placeholders fills in without blocking the page.
      let remaining = pendingArt(list)
      let passes = 0
      while (!cancelled && remaining > 0 && passes < 8) {
        passes += 1
        const next = await window.api.games.resolveOwnedArt()
        if (cancelled) return
        const nextRemaining = pendingArt(next)
        list = next
        setGames(next)
        if (nextRemaining === 0 || nextRemaining >= remaining) break
        remaining = nextRemaining
        await new Promise((resolve) => setTimeout(resolve, 1200))
      }
    }
    load().catch((error) => notify(getErrorMessage(error)))
    return () => {
      cancelled = true
    }
  }, [notify])

  useEffect(() => {
    setArtSize(cardSize)
  }, [cardSize])

  useEffect(() => {
    setStoreFilter(initialFilter)
    viewRef.current.filter = initialFilter
  }, [initialFilter])

  useEffect(() => {
    setQuery(initialQuery)
    viewRef.current.query = initialQuery
  }, [initialQuery])

  useEffect(() => {
    return () => {
      if (viewTimer.current) {
        window.clearTimeout(viewTimer.current)
        onViewChange?.(viewRef.current.filter, viewRef.current.query)
      }
    }
  }, [onViewChange])

  const changeFilter = (filter: StoreFilter): void => {
    setStoreFilter(filter)
    viewRef.current.filter = filter
    onViewChange?.(filter, viewRef.current.query)
  }

  const changeQuery = (value: string): void => {
    setQuery(value)
    viewRef.current.query = value
    if (viewTimer.current) window.clearTimeout(viewTimer.current)
    viewTimer.current = window.setTimeout(() => {
      viewTimer.current = null
      onViewChange?.(viewRef.current.filter, value)
    }, 150)
  }

  useEffect(() => {
    return () => {
      if (artSizeTimer.current) window.clearTimeout(artSizeTimer.current)
    }
  }, [])

  const changeArtSize = (size: number): void => {
    setArtSize(size)
    if (artSizeTimer.current) window.clearTimeout(artSizeTimer.current)
    artSizeTimer.current = window.setTimeout(() => onCardSizeChange?.(size), 150)
  }

  const gridStyle = { '--library-card-size': `${artSize}px` } as CSSProperties

  const addGame = async (): Promise<void> => {
    try {
      const game = await window.api.games.add()
      if (game) {
        await reload()
        notify(`Added ${game.name} to your library.`)
        setEditTarget(game)
      }
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const launch = async (game: Game): Promise<void> => {
    try {
      await window.api.games.launch(game.id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const install = async (game: Game): Promise<void> => {
    try {
      await window.api.games.install(game.id)
      const storeName =
        game.source === 'xbox'
          ? 'the Microsoft Store'
          : game.source === 'epic'
            ? 'Epic Games'
            : 'Steam'
      notify(`Opening ${storeName} to install ${game.name}.`)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const handleArtError = (game: Game): void => {
    const before = game.cover ?? game.imageUrl ?? ''
    if (artAttempted.current.has(game.id)) {
      setFailedArt((previous) => ({ ...previous, [game.id]: before }))
      return
    }
    artAttempted.current.add(game.id)
    window.api.games
      .fallbackArt(game.id)
      .then((next) => {
        setGames(next)
        const updated = next.find((entry) => entry.id === game.id)
        const after = updated?.cover ?? updated?.imageUrl ?? ''
        if (!after || after === before) {
          setFailedArt((previous) => ({ ...previous, [game.id]: before }))
        }
      })
      .catch(() => {
        setFailedArt((previous) => ({ ...previous, [game.id]: before }))
      })
  }

  const setHidden = async (game: Game, hidden: boolean): Promise<void> => {
    try {
      setGames(await window.api.games.setHidden(game.id, hidden))
      notify(
        hidden
          ? `${game.name} hidden — find it under the Hidden filter.`
          : `${game.name} is back in your library.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const scanStores = async (): Promise<void> => {
    setScanning(true)
    try {
      const summary = await window.api.games.scanStores()
      setGames(summary.games)
      const launcherInfo = (summary.launchers ?? []).filter((launcher) => launcher.supported)
      const launcherNames = launcherInfo
        .filter((launcher) => launcher.games > 0)
        .map((launcher) => launcher.label)
      const found =
        summary.steam +
        summary.epic +
        summary.xbox +
        launcherInfo.reduce((total, launcher) => total + launcher.games, 0)
      const stores = [
        summary.steam > 0 ? 'Steam' : null,
        summary.epic > 0 ? 'Epic' : null,
        summary.xbox > 0 ? 'Xbox' : null,
        ...launcherNames
      ]
        .filter(Boolean)
        .join(', ')
      if (summary.added > 0) {
        const ownedNote = summary.owned > 0 ? `, ${summary.owned} owned ready to install` : ''
        notify(
          `Added ${summary.added} game${summary.added === 1 ? '' : 's'} from ${stores || 'your stores'} (${found} installed${ownedNote}).`
        )
      } else if (summary.errors.length > 0) {
        notify(summary.errors[0])
      } else if (found === 0 && summary.owned === 0) {
        notify('No Steam, Epic, Xbox, or other launcher games were found on this PC.')
      } else {
        notify(`All ${found} installed store games are already in your library.`)
      }
      if (summary.games.some((game) => game.source === 'epic' && game.installed === false && !game.imageUrl)) {
        void window.api.games
          .resolveOwnedArt()
          .then(setGames)
          .catch(() => undefined)
      }
    } catch (error) {
      notify(getErrorMessage(error))
    } finally {
      setScanning(false)
    }
  }

  const openStore = async (game: Game): Promise<void> => {
    try {
      await window.api.games.openStore(game.id)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const removeGame = async (): Promise<void> => {
    if (!removeTarget) return
    try {
      setGames(await window.api.games.remove(removeTarget.id))
      notify(`Removed ${removeTarget.name}.`)
      setRemoveTarget(null)
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const handleStoreAdded = async (game: Game): Promise<void> => {
    await reload()
    setStoreDialogOpen(false)
    notify(`Added ${game.name}${game.store ? ` from ${game.store}` : ''}.`)
  }

  const canPlay = (game: Game): boolean => Boolean(game.exePath || game.storeId)

  const buildMenuItems = (game: Game): ContextMenuItem[] => {
    const items: ContextMenuItem[] = []
    if (game.installed === false) {
      items.push({
        label: 'Install',
        icon: <Download size={15} />,
        onClick: () => install(game)
      })
    } else if (canPlay(game)) {
      items.push({ label: 'Play', icon: <Play size={15} />, onClick: () => launch(game) })
    }
    if (game.storeUrl) {
      items.push({
        label: 'Open store page',
        icon: <ExternalLink size={15} />,
        onClick: () => openStore(game)
      })
    }
    if (game.installed !== false && (game.exePath || game.installPath)) {
      items.push({
        label: 'Show in folder',
        icon: <FolderOpen size={15} />,
        onClick: () => window.api.games.showInFolder(game.id)
      })
    }
    // Owned-but-not-installed entries belong to the store and are refreshed by
    // scans, so editing is only available once the game is installed.
    if (game.installed !== false) {
      items.push({
        label: 'Edit game…',
        icon: <Pencil size={15} />,
        onClick: () => setEditTarget(game)
      })
    }
    items.push({ separator: true })
    if (game.hidden) {
      items.push({
        label: 'Show in library',
        icon: <Eye size={15} />,
        onClick: () => setHidden(game, false)
      })
    } else {
      items.push({
        label: 'Hide from library',
        icon: <EyeOff size={15} />,
        onClick: () => setHidden(game, true)
      })
    }
    // Store games stay tied to their account, so they can only be hidden.
    // Hand-added executables can be removed permanently.
    if (!game.source || game.source === 'manual') {
      items.push({
        label: 'Remove from library…',
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => setRemoveTarget(game)
      })
    }
    return items
  }

  // Only offer filters for libraries that actually have entries. Installable
  // or store/launcher games are what make Hidden useful; a manual-only library
  // stays down to All and Exe.
  const availableFilters = useMemo<Array<{ value: StoreFilter; label: string }>>(() => {
    const filters: Array<{ value: StoreFilter; label: string }> = [
      { value: 'all', label: 'All' }
    ]
    if (games.some((game) => game.source === 'steam')) {
      filters.push({ value: 'steam', label: 'Steam' })
    }
    if (games.some((game) => game.source === 'epic')) {
      filters.push({ value: 'epic', label: 'Epic' })
    }
    if (games.some((game) => game.source === 'xbox')) {
      filters.push({ value: 'xbox', label: 'Xbox' })
    }

    const launcherLabels = [
      ...new Set(
        games
          .filter((game) => game.source === 'launcher')
          .map((game) => (game.store ?? '').trim() || 'Other')
      )
    ].sort((a, b) => a.localeCompare(b))
    for (const label of launcherLabels) {
      filters.push({ value: `launcher:${label}` as StoreFilter, label })
    }

    filters.push({ value: 'exe', label: 'Exe' })

    const hasLauncherPresence =
      games.some((game) => Boolean(game.source) && game.source !== 'manual') ||
      games.some((game) => game.installed === false)
    if (hasLauncherPresence) filters.push({ value: 'hidden', label: 'Hidden' })
    return filters
  }, [games])

  useEffect(() => {
    // Wait for the first load so a saved filter isn't cleared while the list is
    // still empty.
    if (!loaded) return
    if (availableFilters.some((filter) => filter.value === storeFilter)) return
    setStoreFilter('all')
    viewRef.current.filter = 'all'
    onViewChange?.('all', viewRef.current.query)
  }, [availableFilters, storeFilter, onViewChange, loaded])

  const isHiddenView = storeFilter === 'hidden'
  const normalizeSearch = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[®™©]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const normalizedQuery = normalizeSearch(query)
  const matchesQuery = (game: Game): boolean =>
    !normalizedQuery || normalizeSearch(game.name).includes(normalizedQuery)
  const hiddenGames = games.filter((game) => game.hidden && matchesQuery(game))

  const matchesFilter = (game: Game): boolean => {
    if (game.hidden) return false
    if (storeFilter === 'all') return true
    if (storeFilter === 'exe') return !game.source || game.source === 'manual'
    if (storeFilter === 'other') return game.source === 'launcher'
    if (storeFilter.startsWith('launcher:')) {
      const label = storeFilter.slice('launcher:'.length)
      return game.source === 'launcher' && ((game.store ?? '').trim() || 'Other') === label
    }
    return game.source === storeFilter
  }

  const installed = isHiddenView
    ? []
    : games.filter(
        (game) => game.installed !== false && matchesFilter(game) && matchesQuery(game)
      )
  const installable = isHiddenView
    ? []
    : games
        .filter(
          (game) => game.installed === false && matchesFilter(game) && matchesQuery(game)
        )
        .sort((a, b) => a.name.localeCompare(b.name))
  const visibleInstallable = showAllInstallable
    ? installable
    : installable.slice(0, INSTALLABLE_PAGE_SIZE)

  const openMenu = (game: Game, x: number, y: number): void => setMenu({ game, x, y })

  const renderCard = (game: Game): ReactElement => {
    const hiddenCard = game.hidden === true
    const installableCard = game.installed === false && !hiddenCard
    const cover = game.cover ?? game.imageUrl
    const artFailed = failedArt[game.id] === (cover ?? '')
    return (
      <button
        type="button"
        className={`game-card ${installableCard ? 'installable' : ''} ${
          hiddenCard ? 'is-hidden' : ''
        } ${menu?.game.id === game.id ? 'menu-open' : ''}`}
        key={game.id}
        onClick={() => {
          if (hiddenCard) return
          setPreviewTarget(game)
        }}
        onDoubleClick={hiddenCard ? () => void setHidden(game, false) : undefined}
        onContextMenu={(event) => {
          event.preventDefault()
          openMenu(game, event.clientX, event.clientY)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            openMenu(game, rect.left + rect.width / 2, rect.top + rect.height / 2)
          }
        }}
        title={
          hiddenCard
            ? `Double-click to show ${game.name}`
            : installableCard
              ? `Install ${game.name}${game.store ? ` via ${game.store}` : ''}`
              : game.description ?? game.name
        }
      >
        <span className="game-source">{storeLabel(game)}</span>
        {cover && !artFailed ? (
          <img
            key={cover}
            className={`game-cover-full ${installableCard ? 'installable-cover' : ''}`}
            src={cover}
            alt={game.name}
            draggable={false}
            loading={installableCard ? 'lazy' : 'eager'}
            onError={() => handleArtError(game)}
          />
        ) : installableCard ? null : game.icon ? (
          <img className="game-icon-full" src={game.icon} alt="" draggable={false} />
        ) : (
          <span className="game-initial">{game.name.slice(0, 1).toUpperCase()}</span>
        )}
        {installableCard && (
          <span className="install-badge" aria-hidden="true">
            <Download size={26} strokeWidth={2.2} />
          </span>
        )}
        {hiddenCard && (
          <span className="hidden-badge" aria-hidden="true">
            <EyeOff size={24} strokeWidth={2.2} />
          </span>
        )}
        <span className="game-hover">
          <span className="game-hover-title">{game.name}</span>
          {hiddenCard ? (
            <span className="game-hover-review">Double-click to show</span>
          ) : installableCard ? (
            <span className="game-hover-review">Click to preview</span>
          ) : (
            game.review && <span className="game-hover-review">{game.review}</span>
          )}
        </span>
      </button>
    )
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Library</h1>
          <p className="page-subtitle">
            Installed games, owned games ready to install, and launcher libraries.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" onClick={scanStores} disabled={scanning}>
            {scanning ? (
              <Loader2 className="spin" size={16} />
            ) : (
              <RefreshCw size={16} />
            )}
            {scanning ? 'Scanning…' : 'Scan stores'}
          </button>
          <button className="btn btn-ghost" onClick={() => setStoreDialogOpen(true)}>
            <Globe2 size={16} /> Add store link
          </button>
          <button className="btn btn-primary" onClick={addGame}>
            <Plus size={16} /> Add game
          </button>
        </div>
      </header>

      {loaded && games.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <Gamepad2 size={30} />
          </div>
          <h2>Your library is empty</h2>
          <p>
            Scan your installed Steam, Epic, Xbox, and other launcher libraries, add a game
            executable, or paste a store link to pull in official box art, release details, and
            review scores.
          </p>
          <div className="empty-actions">
            <button className="btn btn-primary" onClick={scanStores} disabled={scanning}>
              {scanning ? (
                <Loader2 className="spin" size={16} />
              ) : (
                <RefreshCw size={16} />
              )}
              Scan Steam, Epic & Xbox
            </button>
            <button className="btn btn-ghost" onClick={addGame}>
              <Plus size={16} /> Add game
            </button>
            <button className="btn btn-ghost" onClick={() => setStoreDialogOpen(true)}>
              <Globe2 size={16} /> Add store link
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="library-toolbar">
            <div className="library-toolbar-left">
              <div className="filter-chips" role="group" aria-label="Filter library">
                {availableFilters.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    className={`filter-chip ${storeFilter === filter.value ? 'active' : ''}`}
                    onClick={() => changeFilter(filter.value)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <LibrarySearch value={query} onChange={changeQuery} />
            </div>
            <div className="library-toolbar-right">
              <label className="library-size" title="Box art size">
                <LayoutGrid size={14} />
                <input
                  type="range"
                  min={120}
                  max={280}
                  step={10}
                  value={artSize}
                  onChange={(event) => changeArtSize(Number(event.target.value))}
                  aria-label="Box art size"
                />
              </label>
              <span className="filter-count">
                {isHiddenView ? hiddenGames.length : installed.length + installable.length} shown
              </span>
            </div>
          </div>

          {isHiddenView ? (
            hiddenGames.length > 0 ? (
              <div className="games-grid" style={gridStyle}>
                {hiddenGames.map(renderCard)}
              </div>
            ) : (
              <p className="hint library-filter-empty">
                {normalizedQuery
                  ? `No hidden games match “${query.trim()}”.`
                  : 'No hidden games. Right-click a game and choose “Hide from library”.'}
              </p>
            )
          ) : (
            <>
          {installed.length === 0 && installable.length === 0 && (
            <p className="hint library-filter-empty">
              {normalizedQuery
                ? `No games match “${query.trim()}”.`
                : 'No games match this filter.'}
            </p>
          )}

          {installed.length > 0 && (
            <div className="games-grid" style={gridStyle}>
              {installed.map(renderCard)}

              <button className="game-card add-game-card" onClick={addGame}>
                <span className="add-game-plus">
                  <Plus size={22} />
                </span>
                <span className="add-game-label">Add game</span>
              </button>
            </div>
          )}

          {installable.length > 0 && (
            <section className="installable-section">
              <div className="library-section-header">
                <div>
                  <h2>Ready to install</h2>
                  <p className="card-sub">
                    Owned but not installed — open a cover and choose Install to hand off to its
                    store.
                  </p>
                </div>
                <span className="installable-count">
                  {installable.length} game{installable.length === 1 ? '' : 's'}
                </span>
              </div>

              {!hasSteamKey && onOpenSettings && (
                <button className="library-hint" onClick={onOpenSettings}>
                  <span>
                    Add a Steam Web API key to list owned Steam games here.
                  </span>
                  <span className="library-hint-action">Open Settings</span>
                </button>
              )}

              <div className="games-grid installable-grid" style={gridStyle}>
                {visibleInstallable.map(renderCard)}
              </div>

              {installable.length > visibleInstallable.length && (
                <button
                  className="btn btn-ghost installable-more"
                  onClick={() => setShowAllInstallable(true)}
                >
                  Show all {installable.length} owned games
                </button>
              )}
            </section>
          )}
            </>
          )}
        </>
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Remove game"
          message={`Remove ${removeTarget.name} from the library? ${
            removeTarget.exePath
              ? 'The game stays installed — only the shortcut is deleted.'
              : 'Its entry and saved art are deleted.'
          }`}
          confirmLabel="Remove"
          onConfirm={removeGame}
          onClose={() => setRemoveTarget(null)}
        />
      )}

      {storeDialogOpen && (
        <StoreGameDialog onClose={() => setStoreDialogOpen(false)} onAdded={handleStoreAdded} />
      )}

      {editTarget && (
        <GameEditorDialog
          game={editTarget}
          onClose={() => setEditTarget(null)}
          onUpdated={reload}
          notify={notify}
        />
      )}

      {previewTarget && (
        <GamePreviewDialog
          game={previewTarget}
          notify={notify}
          onClose={() => setPreviewTarget(null)}
          onLaunch={(game) => {
            void launch(game)
            setPreviewTarget(null)
          }}
          onInstall={(game) => {
            void install(game)
            setPreviewTarget(null)
          }}
          onOpenStore={(game) => {
            void openStore(game)
          }}
        />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.game.name}
          items={buildMenuItems(menu.game)}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  )
}
