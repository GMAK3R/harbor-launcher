import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Loader2, Search } from 'lucide-react'
import type { Game, SteamSearchResult } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import Modal from './Modal'

interface Props {
  game: Game
  onClose: () => void
  onUpdated: () => void
  notify: (message: string) => void
}

export default function GameEditorDialog({ game, onClose, onUpdated, notify }: Props) {
  const [name, setName] = useState(game.name)
  const [description, setDescription] = useState(game.description ?? '')
  const [coverPreview, setCoverPreview] = useState<string | undefined>(game.cover)
  const [iconPreview, setIconPreview] = useState<string | undefined>(game.icon)
  const [coverDataUrl, setCoverDataUrl] = useState<string | null | undefined>(undefined)
  const [exePath, setExePath] = useState(game.exePath)
  const [store, setStore] = useState(game.store)
  const [review, setReview] = useState(game.review)
  const [query, setQuery] = useState(game.storeUrl ?? game.name)
  const [results, setResults] = useState<SteamSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const syncFromGame = (next: Game): void => {
    setName(next.name)
    setDescription(next.description ?? '')
    setCoverPreview(next.cover)
    setIconPreview(next.icon)
    setCoverDataUrl(undefined)
    setExePath(next.exePath)
    setStore(next.store)
    setReview(next.review)
    setQuery(next.storeUrl ?? next.name)
  }

  const handleCover = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 4 * 1024 * 1024) {
      setError('Pick an image under 4 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result)
      setCoverDataUrl(value)
      setCoverPreview(value)
      setError('')
    }
    reader.readAsDataURL(file)
  }

  const removeCover = (): void => {
    setCoverDataUrl(null)
    setCoverPreview(undefined)
  }

  const chooseExe = async (): Promise<void> => {
    try {
      const updated = await window.api.games.chooseExecutable(game.id)
      if (updated) {
        syncFromGame(updated)
        notify('Executable updated.')
        onUpdated()
      }
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const applyMetadata = async (value: string): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const updated = await window.api.games.applyStore(game.id, value)
      syncFromGame(updated)
      setQuery('')
      setResults([])
      notify(`Metadata applied from ${updated.store ?? 'store'}.`)
      onUpdated()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  const handleFetch = async (): Promise<void> => {
    const value = query.trim()
    if (!value) return
    if (/^https?:\/\//i.test(value) || /^\d+$/.test(value)) {
      await applyMetadata(value)
      return
    }
    setLoading(true)
    setError('')
    setResults([])
    try {
      const found = await window.api.games.searchSteam(value)
      setResults(found)
      if (found.length === 0) {
        setError('No Steam results for that name. Try pasting a store link instead.')
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await window.api.games.update(game.id, { name, description, coverDataUrl })
      onUpdated()
      notify('Game updated.')
      onClose()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Edit game" wide onClose={onClose}>
      <form onSubmit={save}>
        <div className="game-editor">
          <div className="editor-cover-column">
            <div className="editor-cover">
              {coverPreview ? (
                <img src={coverPreview} alt="" />
              ) : iconPreview ? (
                <img className="editor-icon" src={iconPreview} alt="" />
              ) : (
                <span>{(name.trim() || '?').slice(0, 1).toUpperCase()}</span>
              )}
            </div>
            <div className="editor-cover-actions">
              <label className="btn btn-ghost btn-small">
                Change art
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleCover}
                  hidden
                />
              </label>
              {coverPreview && (
                <button type="button" className="link-btn muted" onClick={removeCover}>
                  Remove art
                </button>
              )}
            </div>
          </div>

          <div className="editor-main">
            <div className="field">
              <label htmlFor="game-name">Name</label>
              <input
                id="game-name"
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus
              />
            </div>

            <div className="field">
              <label>Executable</label>
              <div className="editor-exe-row">
                <span className={`path-box exe-box ${exePath ? '' : 'empty'}`}>
                  {exePath ?? 'No executable attached yet'}
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={chooseExe}>
                  {exePath ? 'Change…' : 'Add…'}
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="game-description">Description</label>
              <textarea
                id="game-description"
                className="input textarea"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Notes, developer, release date…"
              />
            </div>
          </div>
        </div>

        <div className="editor-meta">
          <span className="editor-meta-label">Store metadata</span>
          <div className="meta-fetch-row">
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleFetch()
                }
              }}
              placeholder="Paste a store link, Steam app ID, or type a name to search Steam…"
              spellCheck={false}
            />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleFetch}
              disabled={loading || !query.trim()}
            >
              {loading ? <Loader2 className="spin" size={15} /> : <Search size={15} />}
              {loading ? 'Working…' : 'Fetch'}
            </button>
          </div>

          <div className="editor-store-line">
            {store && <span className="store-chip">{store}</span>}
            {review && <span className="hint">{review}</span>}
            {!store && (
              <span className="hint">
                Search by name or paste a Steam, itch.io, GOG, or Epic link. Fetching replaces the
                current art and description with official data.
              </span>
            )}
          </div>

          {results.length > 0 && (
            <div className="search-results">
              {results.map((result) => (
                <button
                  key={result.appId}
                  type="button"
                  className="search-result"
                  onClick={() => applyMetadata(result.appId)}
                  disabled={loading}
                >
                  {result.image ? (
                    <img src={result.image} alt="" />
                  ) : (
                    <span className="search-result-fallback" />
                  )}
                  <span>{result.name}</span>
                </button>
              ))}
            </div>
          )}

          {error && <div className="form-error meta-error">{error}</div>}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
