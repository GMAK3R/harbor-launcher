import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FolderOpen, Gamepad2, Globe2, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import type { Game } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'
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
            <div className="game-card" key={game.id} title={game.description ?? game.name}>
              <button
                className="game-art"
                onClick={() => (game.exePath ? launch(game) : openStore(game))}
                title={game.exePath ? `Launch ${game.name}` : `Open ${game.name} store page`}
              >
                {game.cover ? (
                  <img className="game-cover" src={game.cover} alt={game.name} />
                ) : game.icon ? (
                  <img className="game-icon" src={game.icon} alt="" />
                ) : (
                  <span className="game-initial">{game.name.slice(0, 1).toUpperCase()}</span>
                )}
                <span className="game-play">
                  {game.exePath ? (
                    <Play size={20} fill="currentColor" />
                  ) : (
                    <ExternalLink size={20} />
                  )}
                </span>
                {game.review && (
                  <span className="game-review" title={game.review}>
                    {game.review}
                  </span>
                )}
              </button>

              <div className="game-title-row">
                <span className="game-title" title={game.name}>
                  {game.name}
                </span>
                {game.store && <span className="store-chip">{game.store}</span>}
              </div>

              <div className="game-actions">
                {game.exePath && (
                  <button className="icon-btn" onClick={() => launch(game)} title="Launch">
                    <Play size={14} />
                  </button>
                )}
                {game.exePath && (
                  <button
                    className="icon-btn"
                    onClick={() => window.api.games.showInFolder(game.id)}
                    title="Show in folder"
                  >
                    <FolderOpen size={14} />
                  </button>
                )}
                {game.storeUrl && (
                  <button
                    className="icon-btn"
                    onClick={() => openStore(game)}
                    title="Open store page"
                  >
                    <ExternalLink size={14} />
                  </button>
                )}
                <button
                  className="icon-btn"
                  onClick={() => setEditTarget(game)}
                  title="Edit game"
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-btn danger"
                  onClick={() => setRemoveTarget(game)}
                  title="Remove from library"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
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
    </section>
  )
}
