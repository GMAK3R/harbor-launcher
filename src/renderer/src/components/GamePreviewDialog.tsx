import { useEffect, useState } from 'react'
import { Download, ExternalLink, EyeOff, Pencil, Play, Trash2 } from 'lucide-react'
import type { Game, GamePreview } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import Modal from './Modal'

interface Props {
  game: Game
  notify: (message: string) => void
  onClose: () => void
  onLaunch: (game: Game) => void
  onInstall: (game: Game) => void
  onOpenStore: (game: Game) => void
  onEdit?: (game: Game) => void
  onHide: (game: Game) => void
  onRemove?: (game: Game) => void
}

/**
 * Library detail sheet: store screenshots and a short description, with the
 * launch/install action kept separate from opening the card.
 */
export default function GamePreviewDialog({
  game,
  notify,
  onClose,
  onLaunch,
  onInstall,
  onOpenStore,
  onEdit,
  onHide,
  onRemove
}: Props) {
  const [preview, setPreview] = useState<GamePreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [active, setActive] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    window.api.games
      .preview(game.id)
      .then((data) => {
        if (cancelled) return
        setPreview(data)
        setActive(0)
      })
      .catch((error) => {
        if (!cancelled) notify(getErrorMessage(error))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [game.id, notify])

  const fallback = game.cover ?? game.imageUrl
  const images = preview?.images.length ? preview.images : fallback ? [fallback] : []
  const activeImage = images[Math.min(active, Math.max(0, images.length - 1))]
  const description = preview?.description ?? game.description ?? null
  const installable = game.installed === false
  const manual = !game.source || game.source === 'manual'

  return (
    <Modal title={game.name} wide onClose={onClose}>
      <div className="game-preview">
        <div className="preview-gallery">
          {loading ? (
            <div className="preview-loading" />
          ) : activeImage ? (
            <img className="preview-main" src={activeImage} alt="" />
          ) : (
            <div className="preview-empty">No preview images</div>
          )}
          {images.length > 1 && (
            <div className="preview-thumbs">
              {images.slice(0, 8).map((url, index) => (
                <button
                  key={url}
                  type="button"
                  className={`preview-thumb ${index === active ? 'active' : ''}`}
                  onClick={() => setActive(index)}
                  aria-label={`Preview image ${index + 1}`}
                >
                  <img src={url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="preview-info">
          <div className="preview-meta">
            <span className="store-chip">
              {game.source === 'steam' ? 'Steam' : game.source === 'epic' ? 'Epic' : 'Exe'}
            </span>
            {installable && <span className="preview-owned">Owned · not installed</span>}
            {game.review && <span className="preview-review">{game.review}</span>}
          </div>

          <p className={`preview-description ${description ? '' : 'muted'}`}>
            {description ?? 'No description available.'}
          </p>

          <div className="preview-actions">
            {installable ? (
              <button className="btn btn-primary" onClick={() => onInstall(game)}>
                <Download size={15} /> Install
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => onLaunch(game)}>
                <Play size={15} /> Play
              </button>
            )}
            {game.storeUrl && (
              <button className="btn btn-ghost" onClick={() => onOpenStore(game)}>
                <ExternalLink size={15} /> Store page
              </button>
            )}
            {!installable && onEdit && (
              <button className="btn btn-ghost" onClick={() => onEdit(game)}>
                <Pencil size={15} /> Edit
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => onHide(game)}>
              <EyeOff size={15} /> Hide
            </button>
            {manual && onRemove && (
              <button className="btn btn-ghost preview-remove" onClick={() => onRemove(game)}>
                <Trash2 size={15} /> Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
