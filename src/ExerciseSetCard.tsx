import { useId } from 'react'
import './workout.css'
import { formatClock } from './domain/clock'
import type { LoadUnit, MeasurementMode } from './domain/types'
import { MenuButton } from './MenuButton'
import { usesLoad, usesReps, usesTime } from './measurement'
import { RestRow } from './RestRow'
import { columnStyle, SetRow, type SetRowView } from './SetRow'
import { SwipeToDelete } from './SwipeToDelete'

// TODO: import MAX_SETS_PER_WORKOUT_EXERCISE from './domain/validation' once the backend branch that adds it is merged.
const MAX_SETS_PER_EXERCISE = 50

export type ExerciseSetCardRow = SetRowView & { restSeconds: number; restRemainingSeconds?: number }

export interface ExerciseSetCardProps {
  exerciseName: string
  mode: MeasurementMode
  unit: LoadUnit
  index: number
  count: number
  rows: ExerciseSetCardRow[]
  defaultRestSeconds: number
  /** Renders the card read-only: no inputs, toggles, swipes or menus. */
  finished?: boolean
  /** Time modes only. */
  stopwatch?: { running: boolean; elapsedSeconds: number }
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  onAddSet: () => void
  onToggleStopwatch: () => void
  /** Per-row callbacks, keyed by `SetRowView.id`. */
  onChange: (id: string, patch: Partial<Pick<SetRowView, 'reps' | 'durationSeconds' | 'load'>>) => void
  onCommit: (id: string) => void
  onToggleComplete: (id: string) => void
  onDelete: (id: string) => void
  onToggleRest: (id: string) => void
  onToggleLoadSign?: (id: string) => void
  onRestChange: (id: string, seconds: number) => void
  onRestDelete: (id: string) => void
}

function ReadOnlyRow({ mode, unit, row, exerciseName }: { mode: MeasurementMode; unit: LoadUnit; row: ExerciseSetCardRow; exerciseName: string }) {
  const value = (label: string, text: string) => <span className="set-static-value"><span className="sr-only">{label}: </span>{text || '—'}</span>
  return (
    <div className={`set-row${row.completed ? ' is-done' : ''}`} style={columnStyle(mode)} role="group" aria-label={`Set ${row.number} of ${exerciseName}`}>
      <span className="set-badge is-static">{row.number}</span>
      <span className="set-previous"><span className="sr-only">Previous: </span>{row.previous ?? '—'}</span>
      {usesLoad(mode) && value(`Load (${unit})`, row.load)}
      {usesReps(mode) && value('Reps', row.reps)}
      {usesTime(mode) && value('Time', row.durationSeconds)}
      <span className="set-check is-static" aria-hidden="true">{row.completed ? '✓' : ''}</span>
      <span className="sr-only">{row.completed ? 'Completed' : 'Not completed'}</span>
    </div>
  )
}

/** One exercise as a compact card: header, column labels, a row (and optional rest) per set, and an add-set footer. */
export function ExerciseSetCard(props: ExerciseSetCardProps) {
  const { exerciseName: name, mode, unit, index, count, rows, defaultRestSeconds, finished = false, stopwatch = { running: false, elapsedSeconds: 0 } } = props
  const limitHintId = useId()
  const atLimit = rows.length >= MAX_SETS_PER_EXERCISE
  return (
    <article className="set-card">
      <header className="set-card-header">
        <h2>{name}</h2>
        {!finished && (
          <div className="set-card-actions">
            <button type="button" className="set-card-icon" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => props.onMove(-1)}><span aria-hidden="true">↑</span></button>
            <button type="button" className="set-card-icon" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => props.onMove(1)}><span aria-hidden="true">↓</span></button>
            <MenuButton label={`Actions for ${name}`} items={[{ label: 'Remove exercise', onSelect: props.onRemove, destructive: true }]} />
          </div>
        )}
      </header>

      <div className="set-columns" style={columnStyle(mode)} aria-hidden="true">
        <span>Set</span>
        <span>Previous</span>
        {usesLoad(mode) && <span>{unit}</span>}
        {usesReps(mode) && <span>Reps</span>}
        {usesTime(mode) && <span>Time</span>}
        <span>✓</span>
      </div>

      <div className="set-card-rows">
        {rows.map((row) => (
          <div key={row.id} className="set-card-entry">
            {finished ? (
              <ReadOnlyRow mode={mode} unit={unit} row={row} exerciseName={name} />
            ) : (
              <SwipeToDelete label={`Delete set ${row.number} of ${name}`} onDelete={() => props.onDelete(row.id)}>
                <SetRow
                  exerciseName={name}
                  mode={mode}
                  unit={unit}
                  view={row}
                  onChange={(patch) => props.onChange(row.id, patch)}
                  onCommit={() => props.onCommit(row.id)}
                  onToggleComplete={() => props.onToggleComplete(row.id)}
                  onDelete={() => props.onDelete(row.id)}
                  onToggleRest={() => props.onToggleRest(row.id)}
                  onToggleLoadSign={props.onToggleLoadSign && (() => props.onToggleLoadSign?.(row.id))}
                />
              </SwipeToDelete>
            )}
            {row.hasRest && (finished
              ? <div className="rest-row is-static"><span className="rest-line" aria-hidden="true" /><span className="rest-time">{formatClock(row.restSeconds)}<span className="sr-only"> rest after set {row.number}</span></span></div>
              : <RestRow exerciseName={name} setNumber={row.number} seconds={row.restSeconds} remainingSeconds={row.restRemainingSeconds} onChange={(seconds) => props.onRestChange(row.id, seconds)} onDelete={() => props.onRestDelete(row.id)} />)}
          </div>
        ))}
      </div>

      {!finished && usesTime(mode) && (
        <button type="button" className={`set-stopwatch${stopwatch.running ? ' is-running' : ''}`} onClick={props.onToggleStopwatch} aria-label={`${stopwatch.running ? 'Stop' : 'Start'} stopwatch for ${name}`}>
          <span aria-hidden="true">{stopwatch.running ? `■ ${formatClock(stopwatch.elapsedSeconds)}` : '▶ Stopwatch'}</span>
        </button>
      )}
      {!finished && (
        <>
          <button type="button" className="set-add" aria-label={`Add set to ${name}`} disabled={atLimit} aria-describedby={atLimit ? limitHintId : undefined} onClick={props.onAddSet}>+ Add Set ({formatClock(defaultRestSeconds)})</button>
          {atLimit && <p className="set-limit-hint" id={limitHintId}>Limit of {MAX_SETS_PER_EXERCISE} sets.</p>}
        </>
      )}
    </article>
  )
}
