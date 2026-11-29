import { useId, useState, type FormEvent } from 'react'
import type { Workout } from './domain/types'
import { MAX_DEFAULT_REST_SECONDS } from './domain/validation'
import { Sheet } from './Sheet'
import type { WorkoutRepository } from './storage/repository'
import './workoutHeader.css'

export interface WorkoutDetailsSheetProps {
  repository: WorkoutRepository
  workout: Workout
  defaultRestSeconds: number
  /** Called after both the details and the rest default were persisted. The sheet then calls `onClose`. */
  onSaved: (workout: Workout, defaultRestSeconds: number) => void
  onClose: () => void
}

const REST_MESSAGE = `Default rest must be a whole number of seconds from 0 to ${MAX_DEFAULT_REST_SECONDS}.`

/** Returns the parsed rest seconds, or undefined for blank, fractional or out-of-range text. */
function parseRest(text: string): number | undefined {
  if (text.trim() === '') return undefined
  const value = Number(text)
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DEFAULT_REST_SECONDS ? value : undefined
}

export function WorkoutDetailsSheet({ repository, workout, defaultRestSeconds, onSaved, onClose }: WorkoutDetailsSheetProps) {
  const [name, setName] = useState(workout.name ?? '')
  const [notes, setNotes] = useState(workout.notes ?? '')
  const [restText, setRestText] = useState(String(defaultRestSeconds))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const errorId = useId()

  /** Reverts an invalid rest entry to the stored value and explains why. */
  function revertRest() {
    setRestText(String(defaultRestSeconds))
    setError(REST_MESSAGE)
  }

  async function save(event?: FormEvent) {
    event?.preventDefault()
    const rest = parseRest(restText)
    if (rest === undefined) {
      revertRest()
      return
    }
    setSaving(true)
    setError('')
    try {
      if (rest !== defaultRestSeconds) await repository.saveDefaultRestSeconds(rest)
      const updated = await repository.updateWorkoutDetails(workout.id, { name: name.trim() || undefined, notes: notes.trim() || undefined })
      onSaved(updated, rest)
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save workout details.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title="Workout details"
      onClose={onClose}
      footer={<button type="submit" form="workout-details-form" className="sheet-primary" disabled={saving}>Save</button>}
    >
      <form id="workout-details-form" className="workout-details-form" onSubmit={(event) => void save(event)} noValidate>
        <label className="form-label">Workout name <span className="optional-label">Optional</span>
          <input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Give this session a name" />
        </label>
        <label className="form-label">Workout notes <span className="optional-label">Optional</span>
          <textarea rows={3} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="How are you feeling? Anything to remember?" />
        </label>
        <label className="form-label">Default rest between sets <span className="optional-label">seconds</span>
          <input
            aria-label="Default rest seconds"
            aria-invalid={error === REST_MESSAGE}
            aria-describedby={error ? errorId : undefined}
            type="number" inputMode="numeric" min="0" max={MAX_DEFAULT_REST_SECONDS} step="1"
            value={restText}
            onChange={(event) => setRestText(event.target.value)}
            onBlur={(event) => { if (parseRest(event.target.value) === undefined) revertRest() }}
          />
        </label>
        {error && <p id={errorId} className="catalog-error" role="alert">{error}</p>}
      </form>
    </Sheet>
  )
}
