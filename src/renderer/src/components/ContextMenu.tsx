import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export interface ContextMenuItem {
  label?: string
  icon?: ReactNode
  onClick?: () => void
  danger?: boolean
  separator?: boolean
  checked?: boolean
}

interface Props {
  x: number
  y: number
  title?: string
  items: ContextMenuItem[]
  onClose: () => void
}

export default function ContextMenu({ x, y, title, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x, y })

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    setPosition({
      x: Math.max(6, Math.min(x, window.innerWidth - rect.width - 10)),
      y: Math.max(6, Math.min(y, window.innerHeight - rect.height - 10))
    })
  }, [x, y])

  useEffect(() => {
    const handlePointer = (event: MouseEvent): void => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    const close = (): void => onClose()

    window.addEventListener('mousedown', handlePointer)
    window.addEventListener('keydown', handleKey)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="context-menu"
      style={{ left: position.x, top: position.y }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      {title && (
        <div className="context-menu-title" title={title}>
          {title}
        </div>
      )}
      {items.map((item, index) =>
        item.separator ? (
          <div className="context-menu-separator" key={`separator-${index}`} />
        ) : (
          <button
            key={item.label ?? index}
            type="button"
            role="menuitem"
            className={`context-menu-item ${item.danger ? 'danger' : ''}`}
            onClick={() => {
              item.onClick?.()
              onClose()
            }}
          >
            <span className="context-menu-icon">{item.icon}</span>
            <span>{item.label}</span>
            {item.checked && <Check size={14} className="context-menu-check" />}
          </button>
        )
      )}
    </div>
  )
}
