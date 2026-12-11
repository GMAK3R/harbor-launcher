import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FolderOpen, Gamepad2, Globe2, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import type { Game } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import GameEditorDialog from './GameEditorDialog'
import StoreGameDialog from './StoreGameDialog'

interface Props {
  notify: (message: string) => void
}

export default function LibraryTab({ notify }: Props) {
  const [games, setGames] = useState<Game[]>([])
  const [loaded, setLoaded] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Game | null>(null)
  const [storeDialogOpen, setStoreDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Game | null>(null)
  const [menu, setMenu] = useState<{ game: Game; x: number; y: number } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    setGames(await window.api.games.list())
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload().catch((error) => notify(getErrorMessage(error)))
  }, [reload, notify])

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

  const buildMenuItems = (game: Game): ContextMenuItem[] => {
    const items: ContextMenuItem[] = []
    if (game.exePath) {
      items.push({ label: 'Play', icon: <Play size={15} />, onClick: () => launch(game) })
    }
    if (game.storeUrl) {
      items.push({
        label: 'Open store page',
        icon: <ExternalLink size={15} />,
        onClick: () => openStore(game)
      })
    }
    if (game.exePath) {
      items.push({
        label: 'Show in folder',
        icon: <FolderOpen size={15} />,
        onClick: () => window.api.games.showInFolder(game.id)
      })
    }
    items.push({ label: 'Edit game…', icon: <Pencil size={15} />, onClick: () => setEditTarget(game) })
    items.push({ separator: true })
    items.push({
      label: 'Remove from library…',
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => setRemoveTarget(game)
    })
    return items
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Library</h1>
          <p className="page-subtitle">Installed games and store entries, one click away.</p>
        </div>
        <div className="header-actions">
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
            Add a local game executable, or paste a Steam, itch.io, GOG, or Epic store link to pull
            in official box art, release details, and review scores.
          </p>
          <div className="empty-actions">
            <button className="btn btn-primary" onClick={addGame}>
              <Plus size={16} /> Add your first game
            </button>
            <button className="btn btn-ghost" onClick={() => setStoreDialogOpen(true)}>
              <Globe2 size={16} /> Add store link
            </button>
          </div>
        </div>
      ) : (
        <div className="games-grid">
          {games.map((game) => (
            <button
              type="button"
              className={`game-card ${menu?.game.id === game.id ? 'menu-open' : ''}`}
              key={game.id}
              onClick={() => (game.exePath ? launch(game) : openStore(game))}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenu({ game, x: event.clientX, y: event.clientY })
              }}
              onKeyDown={(event) => {
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                  event.preventDefault()
                  const rect = event.currentTarget.getBoundingClientRect()
                  setMenu({
                    game,
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2
                  })
                }
              }}
              title={game.description ?? game.name}
            >
              {game.cover ? (
                <img className="game-cover-full" src={game.cover} alt={game.name} draggable={false} />
              ) : game.icon ? (
                <img className="game-icon-full" src={game.icon} alt="" draggable={false} />
              ) : (
                <span className="game-initial">{game.name.slice(0, 1).toUpperCase()}</span>
              )}
              <span className="game-hover">
                <span className="game-hover-title">{game.name}</span>
                {game.review && <span className="game-hover-review">{game.review}</span>}
              </span>
            </button>
          ))}

          <button className="game-card add-game-card" onClick={addGame}>
            <span className="add-game-plus">
              <Plus size={22} />
            </span>
            <span className="add-game-label">Add game</span>
          </button>
        </div>
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Remove game"
          message={`Remove ${removeTarget.name} from the library? ${
            removeTarget.exePath ? 'The game stays installed — only the shortcut is deleted.' : 'The store entry and its saved art are deleted.'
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
