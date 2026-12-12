import { useRef, useState } from 'react'
import { FolderMinus, Globe2 } from 'lucide-react'
import type { FolderSnapshot, Site, SiteFolder } from '@shared/types'
import { getErrorMessage } from '../lib/errors'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import Modal from './Modal'

interface Props {
  folder: SiteFolder
  members: Site[]
  autoFocusName?: boolean
  onClose: () => void
  onOpenSite: (site: Site) => void
  onSnapshot: (snapshot: FolderSnapshot) => void
  onFolders: (folders: SiteFolder[]) => void
  notify: (message: string) => void
}

export default function SiteFolderDialog({
  folder,
  members,
  autoFocusName,
  onClose,
  onOpenSite,
  onSnapshot,
  onFolders,
  notify
}: Props) {
  const [name, setName] = useState(folder.name)
  const [menu, setMenu] = useState<{ site: Site; x: number; y: number } | null>(null)
  const skipCommit = useRef(false)

  const commitName = async (): Promise<void> => {
    const trimmed = name.trim() || 'New folder'
    if (trimmed === folder.name) {
      setName(folder.name)
      return
    }
    try {
      const folders = await window.api.sites.renameFolder(folder.id, trimmed)
      setName(folders.find((entry) => entry.id === folder.id)?.name ?? trimmed)
      onFolders(folders)
    } catch (error) {
      setName(folder.name)
      notify(getErrorMessage(error))
    }
  }

  const close = (): void => {
    if (!skipCommit.current) void commitName()
    onClose()
  }

  const ungroup = async (): Promise<void> => {
    try {
      const snapshot = await window.api.sites.ungroupFolder(folder.id)
      skipCommit.current = true
      onSnapshot(snapshot)
      notify(`Removed the ${folder.name} folder.`)
      onClose()
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const removeMember = async (site: Site): Promise<void> => {
    try {
      const snapshot = await window.api.sites.removeFromFolder(site.id)
      onSnapshot(snapshot)
      if (!snapshot.folders.some((entry) => entry.id === folder.id)) {
        skipCommit.current = true
        notify(`Moved ${site.name} out. The folder had fewer than two sites, so it was removed.`)
        onClose()
      } else {
        notify(`Moved ${site.name} out of ${folder.name}.`)
      }
    } catch (error) {
      notify(getErrorMessage(error))
    }
  }

  const memberMenu = (site: Site): ContextMenuItem[] => [
    { label: 'Open', icon: <Globe2 size={15} />, onClick: () => onOpenSite(site) },
    { separator: true },
    {
      label: 'Remove from folder',
      icon: <FolderMinus size={15} />,
      onClick: () => void removeMember(site)
    }
  ]

  return (
    <Modal title={folder.name} onClose={close}>
      <div className="folder-dialog">
        <div className="field">
          <label htmlFor="folder-name">Folder name</label>
          <input
            id="folder-name"
            className="input"
            value={name}
            maxLength={40}
            autoFocus={autoFocusName}
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => void commitName()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
          />
          <span className="hint">Shown under the folder tile.</span>
        </div>

        <div className="folder-members">
          {members.map((site) => (
            <button
              key={site.id}
              type="button"
              className="folder-member"
              title={site.url}
              onClick={() => onOpenSite(site)}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenu({ site, x: event.clientX, y: event.clientY })
              }}
            >
              <span className="folder-member-icon">
                {site.icon ? (
                  <img src={site.icon} alt="" draggable={false} />
                ) : (
                  <span className="site-initial">{site.name.slice(0, 1).toUpperCase()}</span>
                )}
              </span>
              <span className="folder-member-name">{site.name}</span>
            </button>
          ))}
        </div>

        <p className="hint folder-hint">
          Drag another site onto this folder to add it. Right-click a site for more options.
        </p>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void ungroup()}>
            <FolderMinus size={15} /> Ungroup folder
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-primary btn-small" onClick={close}>
            Done
          </button>
        </div>
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.site.name}
          items={memberMenu(menu.site)}
          onClose={() => setMenu(null)}
        />
      )}
    </Modal>
  )
}
