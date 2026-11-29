import { useId, type CSSProperties, type KeyboardEvent } from 'react'
import type { LoadUnit, MeasurementMode } from './domain/types'
import { MenuButton, type MenuItem } from './MenuButton'
import { usesLoad, usesReps, usesTime } from './measurement'

export interface SetRowView {
  id: string
  number: number
  previous?: string
  reps: string
  durationSeconds: string
  load: string
  completed: boolean
  error?: string
  hasRest: boolean
}

export interface SetRowProps {
  exerciseName: string
  mode: MeasurementMode
  unit: LoadUnit
  view: SetRowView
  disabled?: boolean
  onChange: (patch: Partial<Pick<SetRowView, 'reps' | 'durationSeconds' | 'load'>>) => void
  /** Field blur: persist. */
  onCommit: () => void
  onToggleComplete: () => void
  onDelete: () => void
  /** Add or remove the rest after this set. */
  onToggleRest: () => void
  /** Load modes only: flips the load between positive and negative (assisted). */
  onToggleLoadSign?: () => void
}

/** Number of value columns (load, reps/time) a mode shows between "Previous" and the check. */
export const valueColumnCount = (mode: MeasurementMode) => (usesLoad(mode) ? 2 : 1)

export const columnStyle = (mode: MeasurementMode) => ({ '--value-cols': valueColumnCount(mode) }) as CSSProperties

const blurOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === 'Enter') event.currentTarget.blur()
}

/** One compact set line: number menu, previous result, load and reps/time inputs, and the done check. */
export function SetRow({ exerciseName, mode, unit, view, disabled = false, onChange, onCommit, onToggleComplete, onDelete, onToggleRest, onToggleLoadSign }: SetRowProps) {
  const errorId = useId()
  const n = view.number
  const suffix = `set ${n} of ${exerciseName}`
  const describedBy = view.error ? errorId : undefined
  const fieldProps = { type: 'text', disabled, 'aria-describedby': describedBy, 'aria-invalid': view.error ? true : undefined, onBlur: onCommit, onKeyDown: blurOnEnter } as const

  const items: MenuItem[] = []
  if (usesLoad(mode) && onToggleLoadSign) items.push({ label: 'Toggle load sign (±)', onSelect: onToggleLoadSign })
  items.push({ label: view.hasRest ? 'Remove rest timer' : 'Add rest timer', onSelect: onToggleRest })
  items.push({ label: 'Delete set', onSelect: onDelete, destructive: true })

  return (
    <div className="set-row-wrap">
      <div className={`set-row${view.completed ? ' is-done' : ''}`} style={columnStyle(mode)}>
        {disabled
          ? <span className="set-badge is-static">{n}</span>
          : <MenuButton label={`Set ${n} options for ${exerciseName}`} items={items} triggerContent={n} triggerClassName="set-badge" />}
        <span className="set-previous"><span className="sr-only">Previous: </span>{view.previous ?? '—'}</span>
        {usesLoad(mode) && (
          <input {...fieldProps} className="set-input" inputMode="decimal" aria-label={`Load (${unit}) for ${suffix}`} value={view.load} onChange={(event) => onChange({ load: event.target.value })} />
        )}
        {usesReps(mode) && (
          <input {...fieldProps} className="set-input" inputMode="numeric" aria-label={`Reps for ${suffix}`} value={view.reps} onChange={(event) => onChange({ reps: event.target.value })} />
        )}
        {usesTime(mode) && (
          <input {...fieldProps} className="set-input" inputMode="numeric" aria-label={`Time for ${suffix}`} value={view.durationSeconds} onChange={(event) => onChange({ durationSeconds: event.target.value })} />
        )}
        <button type="button" className="set-check" disabled={disabled} aria-pressed={view.completed} aria-label={`Complete ${suffix}`} onClick={onToggleComplete}>
          <span aria-hidden="true">✓</span>
        </button>
      </div>
      {view.error && <p className="set-error" id={errorId} role="alert">{view.error}</p>}
    </div>
  )
}
