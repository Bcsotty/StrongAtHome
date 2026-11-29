import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { formatClock, parseClock } from './domain/clock'
import { SwipeToDelete } from './SwipeToDelete'

export const MAX_REST_SECONDS = 3600

export interface RestRowProps {
  exerciseName: string
  /** The set this rest follows (1-based). */
  setNumber: number
  seconds: number
  /** Set while this rest is counting down; shows the time left and progress along the line. */
  remainingSeconds?: number
  disabled?: boolean
  onChange: (seconds: number) => void
  onDelete: () => void
}

/** The rest after a set: a thin line with its duration; tap to edit inline, swipe left to remove. */
export function RestRow({ exerciseName, setNumber, seconds, remainingSeconds, disabled = false, onChange, onDelete }: RestRowProps) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const finished = useRef(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const base = `Rest after set ${setNumber} of ${exerciseName}`
  const counting = remainingSeconds !== undefined
  const progress = counting && seconds > 0 ? Math.min(1, Math.max(0, 1 - remainingSeconds / seconds)) : 0

  useEffect(() => {
    if (!editing && returnFocus.current) {
      returnFocus.current = false
      buttonRef.current?.focus()
    }
  }, [editing])

  function startEditing() {
    finished.current = false
    setText(formatClock(seconds))
    setEditing(true)
  }

  function finish(commit: boolean) {
    if (finished.current) return
    finished.current = true
    if (commit) {
      const parsed = parseClock(text)
      if (parsed !== undefined && parsed <= MAX_REST_SECONDS && parsed !== seconds) onChange(parsed)
    }
    setEditing(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') { event.preventDefault(); returnFocus.current = true; finish(true) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); returnFocus.current = true; finish(false) }
  }

  const line = editing ? (
    <input
      className="rest-input"
      type="text"
      inputMode="numeric"
      autoFocus
      maxLength={8}
      aria-label={base}
      value={text}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={onKeyDown}
    />
  ) : (
    <button
      ref={buttonRef}
      type="button"
      className="rest-button"
      disabled={disabled}
      aria-label={`${base}: ${formatClock(seconds)}${counting ? `, ${formatClock(remainingSeconds)} remaining` : ''}`}
      onClick={startEditing}
    >
      <span className="rest-time" aria-hidden="true">{formatClock(counting ? remainingSeconds : seconds)}</span>
    </button>
  )

  const row = (
    <div className={`rest-row${counting ? ' is-counting' : ''}${editing ? ' is-editing' : ''}`}>
      <span className="rest-line" aria-hidden="true"><span className="rest-progress" style={{ width: `${progress * 100}%` }} /></span>
      {line}
    </div>
  )
  if (disabled) return row
  return <SwipeToDelete label={`Remove rest after set ${setNumber} of ${exerciseName}`} onDelete={onDelete}>{row}</SwipeToDelete>
}
