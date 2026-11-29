import { useId, type RefObject } from 'react'

/**
 * Search field of the exercise picker. The visible "Clear search" button appears once there is a
 * query; it empties the field and keeps focus (and the iOS keyboard) in the input.
 * The label is a sibling of the button, not a wrapper, so the searchbox name stays "Search exercises".
 */
export function PickerSearch({ value, onChange, inputRef }: {
  value: string
  onChange: (value: string) => void
  inputRef: RefObject<HTMLInputElement | null>
}) {
  const inputId = useId()
  return (
    <div className="picker-search">
      <label htmlFor={inputId} className="sr-only">Search exercises</label>
      <span aria-hidden="true" className="picker-search-icon">⌕</span>
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search exercises"
        autoComplete="off"
        enterKeyHint="search"
      />
      {value && (
        <button
          type="button"
          className="picker-search-clear"
          aria-label="Clear search"
          // Don't let the press blur the input: that would close the keyboard.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  )
}
