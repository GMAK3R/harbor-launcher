import Modal from './Modal'
import type { Game, GameKind } from '@shared/types'

interface Props {
  game: Game
  onApply: (kind: GameKind | null) => void
  onClose: () => void
}

const OPTIONS: { value: GameKind | null; label: string; hint?: string }[] = [
  { value: null, label: 'Automatic', hint: 'Detect from the store and the name' },
  { value: 'game', label: 'Game' },
  { value: 'demo', label: 'Demo / beta / playtest' },
  { value: 'tool', label: 'Tool or application' },
  { value: 'server', label: 'Dedicated server' },
  { value: 'soundtrack', label: 'Soundtrack or extras' },
  { value: 'other', label: 'Other' }
]

/**
 * Lets the user correct how an entry is bucketed by the Library's type filter.
 * "Automatic" drops the override and goes back to store/name detection.
 */
export default function GameTypeDialog({ game, onApply, onClose }: Props) {
  const current = game.kindManual ? game.kind ?? 'game' : null

  return (
    <Modal title={`Content type — ${game.name}`} onClose={onClose}>
      <p className="modal-text">
        Chooses which bucket this entry appears in under the Library's type row. Automatic follows
        the store catalogue and the app name.
      </p>
      <div className="kind-options">
        {OPTIONS.map((option) => (
          <button
            key={option.value ?? 'auto'}
            type="button"
            className={`kind-option ${current === option.value ? 'active' : ''}`}
            onClick={() => onApply(option.value)}
          >
            <span className="kind-option-label">{option.label}</span>
            {option.hint && <span className="kind-option-hint">{option.hint}</span>}
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}
