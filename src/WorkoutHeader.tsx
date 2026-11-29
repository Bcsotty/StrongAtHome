import './workoutHeader.css'
import type { Workout } from './domain/types'
import { formatClock } from './domain/clock'
import { displayWorkoutName } from './domain/workoutNames'
import { MenuButton, type MenuItem } from './MenuButton'
import { formatHistoryDate } from './WorkoutHistory'

export interface WorkoutHeaderProps {
  workout: Workout
  finished: boolean
  /** Whole seconds since start (or completedAt - startedAt once finished); the container computes it. */
  elapsedSeconds: number
  onFinish: () => void
  onEditDetails: () => void
  onSaveAsTemplate: () => void
  /** Called by the "Cancel workout" menu item. The container also renders <CancelWorkoutButton/> at the page bottom. */
  onCancelWorkout: () => void
  finishDisabled?: boolean
}

function CalendarGlyph() {
  return (
    <svg className="wh-glyph" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2 6.5h12M5.5 1.75v2.5M10.5 1.75v2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function ClockGlyph() {
  return (
    <svg className="wh-glyph" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.75V8l2.25 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Sticky toolbar plus the title block of the active-workout screen.
 * Renders two siblings (no wrapper) so the toolbar can stick for the whole height of its parent:
 * mount it directly inside `.workout-view` (or any element as tall as the page), never inside a short wrapper.
 */
export function WorkoutHeader({ workout, finished, elapsedSeconds, onFinish, onEditDetails, onSaveAsTemplate, onCancelWorkout, finishDisabled = false }: WorkoutHeaderProps) {
  const clock = formatClock(elapsedSeconds)
  const items: MenuItem[] = finished
    ? [{ label: 'Save as template', onSelect: onSaveAsTemplate }]
    : [
      { label: 'Edit name & notes', onSelect: onEditDetails },
      { label: 'Save as template', onSelect: onSaveAsTemplate },
      { label: 'Cancel workout', onSelect: onCancelWorkout, destructive: true },
    ]

  return (
    <>
      <div className="workout-toolbar">
        {/* Decorative copy of the elapsed line below; hidden from assistive tech so the time is not announced twice. */}
        <span className="workout-toolbar-time" aria-hidden="true">{clock}</span>
        {!finished && (
          <button type="button" className="workout-finish-button" aria-label="Finish workout" disabled={finishDisabled} onClick={onFinish}>Finish</button>
        )}
      </div>
      <div className="workout-title-block">
        <div className="workout-title-row">
          <h1 id="workout-title">{displayWorkoutName(workout)}</h1>
          <MenuButton label="Workout options" items={items} />
        </div>
        <p className="workout-meta-line"><CalendarGlyph /><span>{formatHistoryDate(workout.startedAt)}</span></p>
        <p className="workout-meta-line workout-elapsed-line">
          <ClockGlyph />
          {finished
            ? <span><span className="workout-completed-label">Completed</span> · {clock}</span>
            : <span><span className="sr-only">Elapsed time </span>{clock}</span>}
        </p>
      </div>
    </>
  )
}

/** Full-width destructive button for the bottom of the page. */
export function CancelWorkoutButton({ onCancel }: { onCancel: () => void }) {
  return <button type="button" className="workout-cancel-button" onClick={onCancel}>Cancel workout</button>
}
