import { useEffect, useState } from 'react'
import { Building2, CalendarDays, Code2, Download, ExternalLink, Play, Star } from 'lucide-react'
import type { Game, GameMeta, GamePreview } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import { formatLastPlayed, formatPlaytime } from '../lib/playtime'
import Modal from './Modal'

function formatReleaseDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

interface Props {
  game: Game
  notify: (message: string) => void
  onClose: () => void
  onLaunch: (game: Game) => void
  onInstall: (game: Game) => void
  onOpenStore: (game: Game) => void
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
  onOpenStore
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
  const lastPlayed = formatLastPlayed(game.lastPlayedAt)
  const meta: GameMeta | null = preview?.meta ?? null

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
              {game.source === 'steam'
                ? 'Steam'
                : game.source === 'epic'
                  ? 'Epic'
                  : game.source === 'xbox'
                    ? 'Xbox'
                    : game.source === 'launcher'
                      ? (game.store ?? 'Other')
                      : 'Exe'}
            </span>
            {installable && <span className="preview-owned">Owned · not installed</span>}
            {game.review && <span className="preview-review">{game.review}</span>}
            {(!installable || game.playtime) && (
              <span className="preview-playtime">
                {game.playtime
                  ? `Played ${formatPlaytime(game.playtime)} · ${
                      game.playtimeSource ?? 'tracked by Harbor'
                    }`
                  : 'Not played yet'}
                {lastPlayed ? ` · last played ${lastPlayed}` : ''}
              </span>
            )}
          </div>

          {meta && (
            <div className="preview-facts">
              {meta.releaseDate && (
                <span title="Release date">
                  <CalendarDays size={13} /> {formatReleaseDate(meta.releaseDate)}
                </span>
              )}
              {typeof meta.rating === 'number' && (
                <span title={`${meta.ratingCount ?? 0} IGDB ratings`}>
                  <Star size={13} /> {meta.rating.toFixed(1)}/10
                  {meta.ratingCount ? ` · ${meta.ratingCount}` : ''}
                </span>
              )}
              {meta.developers.length > 0 && (
                <span title={meta.developers.join(', ')}>
                  <Code2 size={13} /> {meta.developers.slice(0, 2).join(', ')}
                </span>
              )}
              {meta.publishers.length > 0 && (
                <span title={meta.publishers.join(', ')}>
                  <Building2 size={13} /> {meta.publishers.slice(0, 2).join(', ')}
                </span>
              )}
              <button
                type="button"
                className="preview-source"
                title={`Open ${meta.name} on IGDB`}
                onClick={() => void window.api.browser.openExternal(meta.url)}
              >
                IGDB <ExternalLink size={11} />
              </button>
            </div>
          )}

          {meta && meta.genres.length > 0 && (
            <div className="preview-genres">
              {meta.genres.map((genre) => (
                <span className="preview-genre" key={genre}>
                  {genre}
                </span>
              ))}
            </div>
          )}

          <p className={`preview-description ${description ? '' : 'muted'}`}>
            {description ?? 'No description available.'}
          </p>

          <div className="preview-actions">
            {game.storeUrl && (
              <button className="btn btn-ghost preview-store" onClick={() => onOpenStore(game)}>
                <ExternalLink size={15} /> Visit store page
              </button>
            )}
            {installable ? (
              <button className="btn btn-primary preview-launch" onClick={() => onInstall(game)}>
                <Download size={19} /> Install
              </button>
            ) : (
              <button className="btn btn-primary preview-launch" onClick={() => onLaunch(game)}>
                <Play size={19} /> Play
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
