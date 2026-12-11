import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'

interface Props {
  value: string
  onChange: (value: string) => void
}

const MIN_WIDTH = 72
const MAX_WIDTH = 380
const PLACEHOLDER = 'Search'

/**
 * Compact library search: a small magnifier that expands into an input on
 * focus and grows with the text (measured with a hidden span) up to a cap.
 */
export default function LibrarySearch({ value, onChange }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [width, setWidth] = useState(MIN_WIDTH)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (expanded) inputRef.current?.focus()
  }, [expanded])

  useLayoutEffect(() => {
    if (!expanded) return
    const input = inputRef.current
    const context = document.createElement('canvas').getContext('2d')
    if (!input || !context) return
    const style = getComputedStyle(input)
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    // Measure only what the user typed, so the field starts compact on click and
    // grows to the right as the name gets longer.
    const textWidth = context.measureText(value).width
    const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.ceil(textWidth) + 72))
    setWidth(next)
  }, [value, expanded])

  const collapse = (): void => {
    // Keep the field open while it is filtering; collapse once it's empty.
    if (!value) setExpanded(false)
  }

  if (!expanded) {
    return (
      <button
        type="button"
        className="library-search-toggle"
        title="Search games"
        aria-label="Search games"
        onClick={() => setExpanded(true)}
      >
        <Search size={15} />
      </button>
    )
  }

  return (
    <div className="library-search" role="search">
      <Search size={15} className="library-search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        className="library-search-input"
        placeholder={PLACEHOLDER}
        value={value}
        style={{ width }}
        onChange={(event) => onChange(event.target.value)}
        onBlur={collapse}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          onChange('')
          setExpanded(false)
        }}
        aria-label="Search games"
        spellCheck={false}
      />
      {value && (
        <button
          type="button"
          className="library-search-clear"
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <X size={13} />
        </button>
      )}
    </div>
  )
}
