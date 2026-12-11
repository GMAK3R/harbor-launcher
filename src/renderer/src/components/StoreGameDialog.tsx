import { useState, type FormEvent } from 'react'
import { Globe2 } from 'lucide-react'
import type { Game } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import Modal from './Modal'

interface Props {
  onClose: () => void
  onAdded: (game: Game) => void
}

export default function StoreGameDialog({ onClose, onAdded }: Props) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!url.trim()) return
    setLoading(true)
    setError('')
    try {
      const game = await window.api.games.addFromStore(url)
      onAdded(game)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal title="Add store link" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="store-url">Store page URL</label>
          <input
            id="store-url"
            className="input"
            autoFocus
            value={url}
            onChange={(event) => {
              setUrl(event.target.value)
              setError('')
            }}
            placeholder="https://store.steampowered.com/app/…"
            spellCheck={false}
          />
        </div>
        <p className="store-examples">
          Works with Steam app links or IDs, itch.io game pages, GOG, and the Epic Games Store.
          Harbor pulls the official box art, description, and review score. Repack pages and
          key-reseller links are not supported.
        </p>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading || !url.trim()}>
            <Globe2 size={15} /> {loading ? 'Fetching…' : 'Add to library'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
