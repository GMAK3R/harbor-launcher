import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, Gamepad2, Play, Plus, Trash2 } from 'lucide-react'
import type { Game } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ConfirmDialog from './ConfirmDialog'

interface Props {
  notify: (message: string) => void
}

export default function LibraryTab({ notify }: Props) {
  const [games, setGames] = useState<Game[]>([])
  const [loaded, setLoaded] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Game | null>(null)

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

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Library</h1>
          <p className="page-subtitle">The games installed on this PC, one click away.</p>
        </div>
        <button className="btn btn-primary" onClick={addGame}>
          <Plus size={16} /> Add game
        </button>
      </header>

      {loaded && games.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <Gamepad2 size={30} />
          </div>
          <h2>Your library is empty</h2>
          <p>
            Add a game executable and Harbor grabs its icon automatically. Launch it from here
            whenever you feel like playing.
          </p>
          <button className="btn btn-primary" onClick={addGame}>
            <Plus size={16} /> Add your first game
          </button>
        </div>
      ) : (
        <div className="games-grid">
          {games.map((game) => (
            <div className="game-card" key={game.id}>
              <button className="game-art" onClick={() => launch(game)} title={`Launch ${game.name}`}>
                {game.icon ? (
                  <img src={game.icon} alt={game.name} />
                ) : (
                  <span>{game.name.slice(0, 1).toUpperCase()}</span>
                )}
                <span className="game-play">
                  <Play size={20} fill="currentColor" />
                </span>
              </button>
              <div className="game-title" title={game.name}>
                {game.name}
              </div>
              <div className="game-actions">
                <button className="icon-btn" onClick={() => launch(game)} title="Launch">
                  <Play size={14} />
                </button>
                <button
                  className="icon-btn"
                  onClick={() => window.api.games.showInFolder(game.id)}
                  title="Show in folder"
                >
                  <FolderOpen size={14} />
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
          message={`Remove ${removeTarget.name} from the library? The game stays installed — only the shortcut is deleted.`}
          confirmLabel="Remove"
          onConfirm={removeGame}
          onClose={() => setRemoveTarget(null)}
        />
      )}
    </section>
  )
}
