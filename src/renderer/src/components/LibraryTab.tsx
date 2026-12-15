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
  ArrowDownAZ,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Gamepad2,
  Globe2,
  Image as ImageIcon,
  Sparkles,
  LayoutGrid,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Tags,
  Terminal,
  Trash2,
  Waves
} from 'lucide-react'
import type { Game, GameKind, LibraryFilter, LibrarySort } from '@shared/types'
import steamLogo from '../assets/launchers/steam.svg'
import epicLogo from '../assets/launchers/epic.svg'
import xboxLogo from '../assets/launchers/xbox.svg'
import gogLogo from '../assets/launchers/gog.svg'
import ubisoftLogo from '../assets/launchers/ubisoft.svg'
import eaLogo from '../assets/launchers/ea.svg'
import battlenetLogo from '../assets/launchers/battlenet.svg'
import rockstarLogo from '../assets/launchers/rockstar.svg'
import modrinthLogo from '../assets/launchers/modrinth.svg'
import curseforgeLogo from '../assets/launchers/curseforge.svg'
import itchLogo from '../assets/launchers/itch.svg'
import amazonLogo from '../assets/launchers/amazon.svg'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import GameEditorDialog from './GameEditorDialog'
import GameTypeDialog from './GameTypeDialog'
import StoreGameDialog from './StoreGameDialog'
import LibrarySearch from './LibrarySearch'
import GamePreviewDialog from './GamePreviewDialog'
import { formatPlaytime, playtimeLabel } from '../lib/playtime'

interface Props {
  notify: (message: string) => void
  hasSteamKey?: boolean
  onOpenSettings?: () => void
  cardSize?: number
  onCardSizeChange?: (size: number) => void
  initialFilter?: StoreFilter
  initialQuery?: string
  initialSort?: LibrarySort
  onViewChange?: (filter: StoreFilter, query: string) => void
  onSortChange?: (sort: LibrarySort) => void
}

const INSTALLABLE_PAGE_SIZE = 60

type StoreFilter = LibraryFilter

interface LibraryFilterTile {
  value: StoreFilter
  label: string
  count?: number
}

type LauncherGlyph = 'waves' | 'installed' | 'exe' | 'hidden'

interface LauncherLook {
  from: string
  to: string
  mark?: string
  glyph?: LauncherGlyph
  logo?: string
}

const LAUNCHER_LOGOS: Record<string, string> = {
  steam: steamLogo,
  epic: epicLogo,
  xbox: xboxLogo,
  gog: gogLogo,
  ubisoft: ubisoftLogo,
  ea: eaLogo,
  battlenet: battlenetLogo,
  rockstar: rockstarLogo,
  modrinth: modrinthLogo,
  curseforge: curseforgeLogo,
  itch: itchLogo,
  amazon: amazonLogo
}

const LAUNCHER_LOOKS: Record<string, LauncherLook> = {
  all: { from: '#0f766e', to: '#042f2e', glyph: 'waves' },
  installed: { from: '#1d4ed8', to: '#0b1220', glyph: 'installed' },
  exe: { from: '#475569', to: '#0f172a', glyph: 'exe' },
  hidden: { from: '#52525b', to: '#18181b', glyph: 'hidden' },
  other: { from: '#475569', to: '#0f172a', mark: '?' },
  steam: { from: '#1b4b6b', to: '#0b141d', mark: 'S', logo: 'steam' },
  epic: { from: '#34343c', to: '#050505', mark: 'E', logo: 'epic' },
  xbox: { from: '#107c10', to: '#043d04', mark: 'X', logo: 'xbox' },
  gog: { from: '#7b2fbe', to: '#2e1065', mark: 'GOG', logo: 'gog' },
  ubisoft: { from: '#0b64d8', to: '#071a2e', mark: 'U', logo: 'ubisoft' },
  ea: { from: '#e11d48', to: '#1a0508', mark: 'EA', logo: 'ea' },
  'battle.net': { from: '#148eff', to: '#071a2e', mark: 'B', logo: 'battlenet' },
  rockstar: { from: '#f5a623', to: '#2a1a05', mark: 'R*', logo: 'rockstar' },
  modrinth: { from: '#1bd96a', to: '#062e16', mark: 'M', logo: 'modrinth' },
  curseforge: { from: '#f16436', to: '#2a0f05', mark: 'CF', logo: 'curseforge' },
  prism: { from: '#a855f7', to: '#2a0f3a', mark: 'P' },
  polymc: { from: '#3b82f6', to: '#0a1a3a', mark: 'P' },
  multimc: { from: '#94a3b8', to: '#1a1a1a', mark: 'M' },
  atlauncher: { from: '#4ade80', to: '#052e16', mark: 'ATL' },
  gdlauncher: { from: '#c084fc', to: '#2a0f3a', mark: 'GD' },
  technic: { from: '#ef4444', to: '#2a0a0a', mark: 'T' },
  itch: { from: '#fa5c5c', to: '#2a0a0a', mark: 'itch', logo: 'itch' },
  amazon: { from: '#ff9900', to: '#1a1005', mark: 'A', logo: 'amazon' }
}

function lookFor(filter: { value: string; label: string }): LauncherLook {
  const key = filter.value.startsWith('launcher:') ? filter.label.toLowerCase() : filter.value
  return (
    LAUNCHER_LOOKS[key] ?? {
      from: '#475569',
      to: '#0f172a',
      mark: filter.label.slice(0, 3).toUpperCase()
    }
  )
}

function LauncherArt({
  look,
  variant = 'tile',
  count
}: {
  look: LauncherLook
  variant?: 'tile' | 'large'
  count?: number
}): ReactElement {
  const [logoFailed, setLogoFailed] = useState(false)
  const mark = look.mark ?? '?'
  const markClass =
    mark.length >= 3 ? 'mark-3' : mark.length === 2 ? 'mark-2' : 'mark-1'
  const glyphSize = variant === 'large' ? 34 : 24
  const logoSrc = look.logo ? LAUNCHER_LOGOS[look.logo] : undefined
  return (
    <span
      className={`launcher-art ${variant} ${look.glyph ? 'glyph' : ''}`}
      style={{ '--tile-from': look.from, '--tile-to': look.to } as CSSProperties}
    >
      {look.glyph === 'waves' && <Waves size={glyphSize} strokeWidth={2.2} />}
      {look.glyph === 'installed' && <Gamepad2 size={glyphSize} strokeWidth={2.2} />}
      {look.glyph === 'exe' && <Terminal size={glyphSize} strokeWidth={2.2} />}
      {look.glyph === 'hidden' && <EyeOff size={glyphSize} strokeWidth={2.2} />}
      {!look.glyph && logoSrc && !logoFailed && (
        <img
          className="launcher-logo"
          src={logoSrc}
          alt=""
          draggable={false}
          onError={() => setLogoFailed(true)}
        />
      )}
      {!look.glyph && (!logoSrc || logoFailed) && (
        <span className={`launcher-mark ${markClass}`}>{mark}</span>
      )}
      {count !== undefined && count > 0 && <span className="launcher-count">{count}</span>}
    </span>
  )
}

function matchesSource(game: Game, filter: string): boolean {
  if (filter === 'steam' || filter === 'epic' || filter === 'xbox') {
    return game.source === filter
  }
  if (filter.startsWith('launcher:')) {
    const label = filter.slice('launcher:'.length)
    return game.source === 'launcher' && ((game.store ?? '').trim() || 'Other') === label
  }
  return false
}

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
  initialSort = 'default',
  onViewChange,
  onSortChange
}: Props) {
  const [games, setGames] = useState<Game[]>([])
  const [loaded, setLoaded] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Game | null>(null)
  const [storeDialogOpen, setStoreDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Game | null>(null)
  const [previewTarget, setPreviewTarget] = useState<Game | null>(null)
  const [menu, setMenu] = useState<{ game: Game; x: number; y: number } | null>(null)
  const [kindFilter, setKindFilter] = useState<'all' | GameKind>('all')
  const [kindTarget, setKindTarget] = useState<Game | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<LibrarySort>(initialSort)
  const [scanning, setScanning] = useState(false)
  const [toolbarStuck, setToolbarStuck] = useState(false)
  const [controlsStuck, setControlsStuck] = useState(false)
  const [showAllInstallable, setShowAllInstallable] = useState(false)
  const [storeFilter, setStoreFilter] = useState<StoreFilter>(initialFilter)
  const viewRef = useRef({ filter: initialFilter, query: initialQuery })
  const viewTimer = useRef<number | null>(null)
  const [artSize, setArtSize] = useState(cardSize)
  const artSizeTimer = useRef<number | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const artAttempted = useRef(new Set<string>())
  const [failedArt, setFailedArt] = useState<Record<string, string>>({})
  // A new launcher selection starts from "All types".
  useEffect(() => {
    setKindFilter('all')
  }, [storeFilter])

  const installedRef = useRef<HTMLDivElement>(null)
  const readyRef = useRef<HTMLElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)

  // The launcher strip sticks to the top of the Library and the search/sort/size
  // controls park directly beneath it, so each one gets a surface only once
  // artwork is actually scrolling underneath it.
  const measureStuck = useCallback((): void => {
    const page = pageRef.current
    if (!page) return
    setToolbarStuck(page.scrollTop > 6)
    const controls = controlsRef.current
    const toolbar = toolbarRef.current
    if (!controls || !toolbar) return
    const offset =
      controls.getBoundingClientRect().top -
      page.getBoundingClientRect().top -
      toolbar.offsetHeight
    setControlsStuck(offset <= 6)
  }, [])

  useEffect(() => {
    const page = pageRef.current
    if (!page) return undefined
    page.addEventListener('scroll', measureStuck, { passive: true })
    measureStuck()
    return () => page.removeEventListener('scroll', measureStuck)
  }, [measureStuck])

  // Switching launcher adds or removes the hero above the controls, which moves
  // them, so re-measure whenever the layout below the toolbar changes.
  useEffect(() => {
    measureStuck()
  }, [measureStuck, storeFilter, games.length])

  // The sticky controls park under the sticky strip, and section headings jump
  // below both of them instead of underneath them.
  useEffect(() => {
    const toolbar = toolbarRef.current
    const controls = controlsRef.current
    if (!toolbar) return undefined
    const root = document.documentElement
    const apply = (): void => {
      root.style.setProperty('--library-toolbar-h', `${Math.round(toolbar.offsetHeight)}px`)
      if (controls) {
        root.style.setProperty('--library-controls-h', `${Math.round(controls.offsetHeight)}px`)
      }
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(toolbar)
    if (controls) observer.observe(controls)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--library-toolbar-h')
      root.style.removeProperty('--library-controls-h')
    }
  }, [loaded, games.length])

  const reload = useCallback(async (): Promise<void> => {
    setGames(await window.api.games.list())
    setLoaded(true)
  }, [])

  // A game session ended: pull the new playtime in without a manual refresh.
  useEffect(() => window.api.games.onChanged(() => void reload()), [reload])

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

  const changeSort = (sort: LibrarySort): void => {
    setSortMode(sort)
    if (onSortChange) onSortChange(sort)
    else void window.api.settings.setLibrarySort(sort)
  }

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

  const refreshMetadata = async (game: Game): Promise<void> => {
    try {
      const result = await window.api.games.refreshMetadata(game.id)
      await reload()
      notify(
        result.meta
          ? `Updated ${game.name} from IGDB.`
          : result.cover
            ? `Updated box art for ${game.name} from SteamGridDB.`
            : `No metadata or art found for ${game.name}. Add IGDB or SteamGridDB keys in Settings → Game library for better coverage.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const refitArt = async (game: Game): Promise<void> => {
    try {
      const result = await window.api.games.repairCoverArt(game.id)
      setGames(result.games)
      notify(
        result.repaired > 0
          ? `Rebuilt box art for ${game.name}.`
          : `Box art for ${game.name} is already up to date.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  // Per-game choice of what the Discord card shows.
  const setDiscordArt = async (game: Game, mode: 'auto' | 'custom'): Promise<void> => {
    try {
      setGames(await window.api.games.update(game.id, { discordArt: mode }))
      notify(
        mode === 'custom'
          ? `${game.name} will use the custom Discord image.`
          : `${game.name} will use its own box art on Discord.`
      )
    } catch (error) {
      notify(getErrorMessage(error))
    }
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
      items.push({
        label: 'Refit box art',
        icon: <ImageIcon size={15} />,
        onClick: () => void refitArt(game)
      })
      items.push({ separator: true })
      items.push({
        label: 'Discord card: box art',
        icon: <ImageIcon size={15} />,
        checked: game.discordArt !== 'custom',
        onClick: () => void setDiscordArt(game, 'auto')
      })
      items.push({
        label: 'Discord card: custom image',
        icon: <Sparkles size={15} />,
        checked: game.discordArt === 'custom',
        onClick: () => void setDiscordArt(game, 'custom')
      })
    }
    items.push({
      label: 'Refresh metadata & art',
      icon: <RefreshCw size={15} />,
      onClick: () => void refreshMetadata(game)
    })
    items.push({
      label: 'Content type…',
      icon: <Tags size={15} />,
      onClick: () => setKindTarget(game)
    })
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

  // Only offer tiles for libraries that actually have entries. Installable or
  // store/launcher games are what make Hidden useful; a manual-only library
  // stays down to All and Exe.
  const availableFilters = useMemo<LibraryFilterTile[]>(() => {
    const countInstalled = (predicate: (game: Game) => boolean): number =>
      games.filter((game) => game.installed !== false && !game.hidden && predicate(game)).length
    const filters: LibraryFilterTile[] = [{ value: 'all', label: 'All' }]
    const hasLauncherPresence =
      games.some((game) => Boolean(game.source) && game.source !== 'manual') ||
      games.some((game) => game.installed === false)
    const installedTotal = countInstalled(() => true)

    if (hasLauncherPresence && installedTotal > 0) {
      filters.push({ value: 'installed', label: 'Installed', count: installedTotal })
    }
    if (games.some((game) => game.source === 'steam')) {
      filters.push({
        value: 'steam',
        label: 'Steam',
        count: countInstalled((game) => game.source === 'steam')
      })
    }
    if (games.some((game) => game.source === 'epic')) {
      filters.push({
        value: 'epic',
        label: 'Epic',
        count: countInstalled((game) => game.source === 'epic')
      })
    }
    if (games.some((game) => game.source === 'xbox')) {
      filters.push({
        value: 'xbox',
        label: 'Xbox',
        count: countInstalled((game) => game.source === 'xbox')
      })
    }

    const launcherLabels = [
      ...new Set(
        games
          .filter((game) => game.source === 'launcher')
          .map((game) => (game.store ?? '').trim() || 'Other')
      )
    ].sort((a, b) => a.localeCompare(b))
    for (const label of launcherLabels) {
      filters.push({
        value: `launcher:${label}` as StoreFilter,
        label,
        count: countInstalled(
          (game) => game.source === 'launcher' && ((game.store ?? '').trim() || 'Other') === label
        )
      })
    }

    filters.push({
      value: 'exe',
      label: 'Exe',
      count: countInstalled((game) => !game.source || game.source === 'manual')
    })

    if (hasLauncherPresence) {
      filters.push({
        value: 'hidden',
        label: 'Hidden',
        count: games.filter((game) => game.hidden).length
      })
    }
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

  const selectedFilter = availableFilters.find((filter) => filter.value === storeFilter) ?? null
  const isLauncherSelection =
    storeFilter === 'steam' ||
    storeFilter === 'epic' ||
    storeFilter === 'xbox' ||
    storeFilter.startsWith('launcher:')
  const selectedGames = isLauncherSelection
    ? games.filter((game) => !game.hidden && matchesSource(game, storeFilter))
    : []
  const selectedInstalled = selectedGames.filter((game) => game.installed !== false)
  const selectedReady = selectedGames.filter((game) => game.installed === false)

  const scrollToInstalled = (): void => {
    installedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const scrollToReady = (): void => {
    readyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const isHiddenView = storeFilter === 'hidden'
  const isInstalledView = storeFilter === 'installed'
  const normalizeSearch = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[®™©]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const normalizedQuery = normalizeSearch(query)
  const matchesQuery = (game: Game): boolean =>
    !normalizedQuery || normalizeSearch(game.name).includes(normalizedQuery)
  const isManualGame = (game: Game): boolean => !game.source || game.source === 'manual'
  /** Reorders hand-added entries in place, leaving store cards where they are. */
  const applyManualOrder = (list: Game[]): Game[] => {
    const manual = list.filter(isManualGame)
    if (manual.length < 2) return list
    const ordered = [...manual].sort(
      (a, b) =>
        (a.manualOrder ?? Number.MAX_SAFE_INTEGER) -
        (b.manualOrder ?? Number.MAX_SAFE_INTEGER)
    )
    let cursor = 0
    return list.map((game) => (isManualGame(game) ? ordered[cursor++] : game))
  }

  const sortGames = (list: Game[]): Game[] => {
    if (sortMode === 'default') return applyManualOrder(list)
    if (sortMode === 'played-desc' || sortMode === 'played-asc') {
      // Most played first, or least played first; unplayed games count as zero
      // and fall back to name order so the list stays predictable.
      const direction = sortMode === 'played-asc' ? 1 : -1
      return [...list].sort((a, b) => {
        const difference = (a.playtime ?? 0) - (b.playtime ?? 0)
        if (difference !== 0) return direction * difference
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
      })
    }
    const sorted = [...list].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    )
    return sortMode === 'za' ? sorted.reverse() : sorted
  }

  const hiddenGames = sortGames(games.filter((game) => game.hidden && matchesQuery(game)))

  const matchesFilter = (game: Game): boolean => {
    if (game.hidden) return false
    if (storeFilter === 'all') return true
    if (storeFilter === 'installed') return game.installed !== false
    if (storeFilter === 'exe') return !game.source || game.source === 'manual'
    if (storeFilter === 'other') return game.source === 'launcher'
    if (storeFilter.startsWith('launcher:')) {
      const label = storeFilter.slice('launcher:'.length)
      return game.source === 'launcher' && ((game.store ?? '').trim() || 'Other') === label
    }
    return game.source === storeFilter
  }

  const matchesKind = (game: Game): boolean =>
    kindFilter === 'all' || (game.kind ?? 'game') === kindFilter

  // Per-launcher content types: games, demos, dedicated servers, tools, OSTs.
  const isLauncherFilter =
    storeFilter === 'steam' ||
    storeFilter === 'epic' ||
    storeFilter === 'xbox' ||
    storeFilter.startsWith('launcher:')

  const kindOptions = useMemo(() => {
    if (!isLauncherFilter) return []
    const pool = games.filter((game) => !game.hidden && matchesFilter(game))
    const counts = new Map<GameKind, number>()
    for (const game of pool) {
      const kind = game.kind ?? 'game'
      counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }
    const labels: Record<GameKind, string> = {
      game: 'Games',
      demo: 'Demos',
      tool: 'Tools',
      server: 'Servers',
      soundtrack: 'Soundtracks',
      other: 'Other'
    }
    const options: { value: 'all' | GameKind; label: string; count: number }[] = [
      { value: 'all', label: 'All types', count: pool.length }
    ]
    for (const kind of ['game', 'demo', 'tool', 'server', 'soundtrack', 'other'] as GameKind[]) {
      const count = counts.get(kind) ?? 0
      if (count > 0) options.push({ value: kind, label: labels[kind], count })
    }
    return options
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, storeFilter, isLauncherFilter])

  const installed = isHiddenView
    ? []
    : sortGames(
        games.filter(
          (game) =>
            game.installed !== false &&
            matchesFilter(game) &&
            matchesQuery(game) &&
            matchesKind(game)
        )
      )
  const installable = isHiddenView || isInstalledView
    ? []
    : sortGames(
        games.filter(
          (game) =>
            game.installed === false &&
            matchesFilter(game) &&
            matchesQuery(game) &&
            matchesKind(game)
        )
      )
  const visibleInstallable = showAllInstallable
    ? installable
    : installable.slice(0, INSTALLABLE_PAGE_SIZE)

  const openMenu = (game: Game, x: number, y: number): void => setMenu({ game, x, y })

  // Dragging one Exe card onto another reorders them, saved with the library.
  const moveManualGame = async (fromId: string, toId: string): Promise<void> => {
    if (fromId === toId) return
    const ordered = games
      .filter(isManualGame)
      .sort(
        (a, b) =>
          (a.manualOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.manualOrder ?? Number.MAX_SAFE_INTEGER)
      )
    const from = ordered.findIndex((game) => game.id === fromId)
    const to = ordered.findIndex((game) => game.id === toId)
    if (from < 0 || to < 0) return
    const next = [...ordered]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    try {
      setGames(await window.api.games.reorderManual(next.map((game) => game.id)))
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const renderCard = (game: Game): ReactElement => {
    const hiddenCard = game.hidden === true
    const installableCard = game.installed === false && !hiddenCard
    const cover = game.cover ?? game.imageUrl
    const artFailed = failedArt[game.id] === (cover ?? '')
    // Exe cards can be dragged into a custom order while "Launcher order" is on.
    const canDrag = isManualGame(game) && !installableCard && !hiddenCard && sortMode === 'default'
    return (
      <button
        type="button"
        className={`game-card ${installableCard ? 'installable' : ''} ${
          hiddenCard ? 'is-hidden' : ''
        } ${canDrag ? 'can-drag' : ''} ${dragId === game.id ? 'dragging' : ''} ${
          dropId === game.id ? 'drop-target' : ''
        } ${menu?.game.id === game.id ? 'menu-open' : ''}`}
        key={game.id}
        draggable={canDrag}
        onDragStart={(event) => {
          if (!canDrag) return
          setDragId(game.id)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', game.id)
        }}
        onDragEnd={() => {
          setDragId(null)
          setDropId(null)
        }}
        onDragOver={(event) => {
          if (!dragId || dragId === game.id || !canDrag) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDropId(game.id)
        }}
        onDragLeave={() => {
          if (dropId === game.id) setDropId(null)
        }}
        onDrop={(event) => {
          if (!canDrag) return
          event.preventDefault()
          const from = dragId ?? event.dataTransfer.getData('text/plain')
          setDragId(null)
          setDropId(null)
          if (from) void moveManualGame(from, game.id)
        }}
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
          canDrag
            ? `${game.name} — drag onto another Exe card to reorder`
            : hiddenCard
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
            <>
              <span className="game-hover-review">Click to preview</span>
              {game.playtime ? (
                <span className="game-hover-playtime">{playtimeLabel(game)}</span>
              ) : null}
            </>
          ) : (
            <>
              {game.review && <span className="game-hover-review">{game.review}</span>}
              {game.playtime ? (
                <span className="game-hover-playtime">{playtimeLabel(game)}</span>
              ) : null}
            </>
          )}
        </span>
      </button>
    )
  }

  return (
    <section className="page library-page" ref={pageRef}>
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
          <div
            className={`library-toolbar ${toolbarStuck ? 'is-stuck' : ''}`}
            ref={toolbarRef}
          >
            <div className="launcher-strip" role="group" aria-label="Game libraries">
              {availableFilters.map((filter) => {
                const active = storeFilter === filter.value
                return (
                  <button
                    key={filter.value}
                    type="button"
                    className={`launcher-tile ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    title={filter.label}
                    onClick={() => changeFilter(filter.value)}
                  >
                    <LauncherArt look={lookFor(filter)} count={filter.count} />
                    <span className="launcher-tile-label">{filter.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {isLauncherSelection && selectedFilter && (
            <section className="launcher-hero">
              <LauncherArt look={lookFor(selectedFilter)} variant="large" />
              <div className="launcher-hero-info">
                <div>
                  <h2>{selectedFilter.label}</h2>
                  <p className="card-sub">
                    {selectedInstalled.length} installed · {selectedReady.length} ready to
                    install
                  </p>
                </div>
                <div className="launcher-hero-actions">
                  <button className="btn btn-primary btn-small" onClick={scrollToInstalled}>
                    <Gamepad2 size={16} /> Browse installed games
                  </button>
                  {selectedReady.length > 0 && (
                    <button className="btn btn-ghost btn-small" onClick={scrollToReady}>
                      <Download size={16} /> Ready to install
                      <span>{selectedReady.length}</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          <div
            className={`library-controls ${controlsStuck ? 'is-stuck' : ''}`}
            ref={controlsRef}
          >
            <LibrarySearch value={query} onChange={changeQuery} />
            <div className="library-controls-right">
              <label className="library-sort" title="Sort games">
                <ArrowDownAZ size={14} />
                <select
                  value={sortMode}
                  onChange={(event) => changeSort(event.target.value as LibrarySort)}
                  aria-label="Sort games"
                >
                  <option value="default">Launcher order</option>
                  <option value="az">Name A–Z</option>
                  <option value="za">Name Z–A</option>
                  <option value="played-desc">Most played</option>
                  <option value="played-asc">Least played</option>
                </select>
              </label>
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
            <>
              <div className="library-section-heading">
                <div>
                  <h2>Hidden games</h2>
                  <span className="hint">
                    {hiddenGames.length} game{hiddenGames.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
              {hiddenGames.length > 0 ? (
              <div className="games-grid" style={gridStyle}>
                {hiddenGames.map(renderCard)}
              </div>
            ) : (
              <p className="hint library-filter-empty">
                {normalizedQuery
                  ? `No hidden games match “${query.trim()}”.`
                  : 'No hidden games. Right-click a game and choose “Hide from library”.'}
              </p>
              )}
            </>
          ) : (
            <>
          <div className="library-section-heading" ref={installedRef}>
            <div>
              <h2>Installed games</h2>
              <span className="hint">
                {installed.length} game{installed.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {installed.length === 0 && installable.length > 0 && (
            <p className="hint library-filter-empty">
              Nothing installed yet — choose a game from Ready to install below.
            </p>
          )}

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

          {kindOptions.length > 1 && (
            <div className="library-kind-filter" role="group" aria-label="Content type">
              {kindOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`kind-chip ${kindFilter === option.value ? 'active' : ''}`}
                  aria-pressed={kindFilter === option.value}
                  onClick={() => setKindFilter(option.value)}
                >
                  {option.label}
                  <span className="kind-count">{option.count}</span>
                </button>
              ))}
            </div>
          )}

          {installable.length > 0 && (
            <section className="installable-section" ref={readyRef}>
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

      {kindTarget && (
        <GameTypeDialog
          game={kindTarget}
          onClose={() => setKindTarget(null)}
          onApply={async (kind) => {
            try {
              setGames(await window.api.games.setKind(kindTarget.id, kind))
              notify(
                kind
                  ? `${kindTarget.name} marked as ${kind}.`
                  : `${kindTarget.name} is back on automatic detection.`
              )
            } catch (error) {
              notify(getErrorMessage(error))
            }
            setKindTarget(null)
          }}
        />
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
