import { useState, type ChangeEvent, type FormEvent } from 'react'
import type { Site } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import Modal from './Modal'

interface Props {
  site?: Site
  onClose: () => void
  onSaved: (sites: Site[]) => void
  notify: (message: string) => void
}

export default function SiteDialog({ site, onClose, onSaved, notify }: Props) {
  const editing = Boolean(site)
  const [name, setName] = useState(site?.name ?? '')
  const [url, setUrl] = useState(site?.url ?? '')
  const [iconDataUrl, setIconDataUrl] = useState<string | null | undefined>(undefined)
  const [preview, setPreview] = useState<string | undefined>(site?.icon)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [removeConfirm, setRemoveConfirm] = useState(false)

  const handleFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setError('Pick an image under 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      setIconDataUrl(result)
      setPreview(result)
      setError('')
    }
    reader.readAsDataURL(file)
  }

  const clearIcon = (): void => {
    setIconDataUrl(null)
    setPreview(undefined)
  }

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const input = { name, url, iconDataUrl }
      const next = editing
        ? await window.api.sites.update(site!.id, input)
        : await window.api.sites.add(input)
      onSaved(next)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!site) return
    try {
      const next = await window.api.sites.remove(site.id)
      notify(`Removed ${site.name}.`)
      onSaved(next)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <Modal title={editing ? 'Edit site' : 'Add site'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="icon-picker">
          <div className="icon-preview">
            {preview ? (
              <img src={preview} alt="" />
            ) : (
              <span>{(name.trim() || '?').slice(0, 1).toUpperCase()}</span>
            )}
          </div>
          <div className="icon-picker-actions">
            <label className="btn btn-ghost btn-small">
              Choose image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleFile}
                hidden
              />
            </label>
            {preview && (
              <button type="button" className="link-btn muted" onClick={clearIcon}>
                Remove image
              </button>
            )}
            <span className="hint">Leave empty to fetch the site&apos;s favicon.</span>
          </div>
        </div>

        <div className="field">
          <label htmlFor="site-name">Name</label>
          <input
            id="site-name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="My favorite site"
            autoFocus
          />
        </div>

        <div className="field">
          <label htmlFor="site-url">URL</label>
          <input
            id="site-url"
            className="input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com"
            spellCheck={false}
          />
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="modal-actions">
          {editing &&
            (removeConfirm ? (
              <div className="confirm-inline">
                <span>Delete this site?</span>
                <button type="button" className="link-btn danger-text" onClick={handleDelete}>
                  Yes, delete
                </button>
                <button type="button" className="link-btn muted" onClick={() => setRemoveConfirm(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="link-btn danger-text" onClick={() => setRemoveConfirm(true)}>
                Delete site
              </button>
            ))}
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add site'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
