import type { ExercisePersonalBests, LoadUnit, SetEntry, WorkoutExercise } from './domain/types'
import { formatLoad } from './domain/units'
import { usesLoad, usesReps, usesTime } from './measurement'
import { formatTimer, type SetForm } from './setForm'

export interface WorkoutExerciseCardProps {
  entry: WorkoutExercise
  index: number
  count: number
  finished: boolean
  unit: LoadUnit
  defaultRestSeconds: number
  busy: boolean
  sets: SetEntry[]
  form: SetForm
  bests: ExercisePersonalBests
  hasRecentSet: boolean
  newBestSetIds: string[]
  /** The set being edited in place, if it belongs to this exercise. */
  editing?: { setId: string; form: SetForm }
  /** Epoch ms when this exercise's stopwatch started, if it is running. */
  stopwatchStartedAt?: number
  clockNow: number
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  onFormChange: (patch: Partial<SetForm>) => void
  onPrefill: () => void
  onAddSet: () => void
  onToggleStopwatch: () => void
  onEditStart: (set: SetEntry) => void
  onEditChange: (form: SetForm) => void
  onEditCancel: () => void
  onEditSave: (set: SetEntry) => void
  onDeleteSet: (set: SetEntry) => void
}

/** One exercise in the active workout: heading and reorder controls, logged sets, and the new-set form. */
export function WorkoutExerciseCard(props: WorkoutExerciseCardProps) {
  const { entry, index, count, finished, unit, defaultRestSeconds, busy, sets, form, bests, editing, stopwatchStartedAt, clockNow } = props
  const mode = entry.measurementModeSnapshot
  const name = entry.exerciseNameSnapshot
  const stopwatchRunning = stopwatchStartedAt !== undefined
  const editForm = editing?.form
  return (
    <article className="workout-exercise-card">
      <div className="workout-exercise-heading">
        <div className="exercise-monogram" aria-hidden="true">{index + 1}</div>
        <div className="exercise-card-copy"><h2>{name}</h2><p>{mode.replace('-', ' + ')}{unit ? ` · ${unit}` : ''}</p>
          {(bests.maxReps !== undefined || bests.longestDurationSeconds !== undefined || bests.greatestLoadAdjustmentKg !== undefined) && <p className="personal-best-summary">Logged bests: {[bests.maxReps !== undefined ? `${bests.maxReps} reps` : '', bests.longestDurationSeconds !== undefined ? formatTimer(bests.longestDurationSeconds) : '', bests.greatestLoadAdjustmentKg !== undefined ? formatLoad(bests.greatestLoadAdjustmentKg, unit) : ''].filter(Boolean).join(' · ')}</p>}
          {(bests.completedSetCount ?? 0) > 0 && <p className="personal-best-summary">History: {bests.completedSetCount} sets{bests.totalReps !== undefined ? ` · ${bests.totalReps} total reps` : ''}{bests.totalDurationSeconds !== undefined ? ` · ${formatTimer(bests.totalDurationSeconds)} total time` : ''}</p>}
        </div>
        {!finished && <div className="reorder-actions" role="group" aria-label={`Reorder ${name}`}>
          <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => props.onMove(-1)}>↑</button>
          <button type="button" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => props.onMove(1)}>↓</button>
          <button type="button" aria-label={`Remove ${name}`} onClick={props.onRemove}>×</button>
        </div>}
      </div>

      {entry.targetSets && entry.targetSets.length > 0 && <p className="template-target-summary">Template targets: {entry.targetSets.length} sets · {entry.targetSets.map((target) => `${target.reps !== undefined ? `${target.reps} reps` : target.durationSeconds !== undefined ? formatTimer(target.durationSeconds) : 'Set'}${target.restSecondsAfter !== undefined && target.restSecondsAfter > 0 ? ` · rest ${formatTimer(target.restSecondsAfter)}` : ''}`).join(' / ')}</p>}

      {sets.length > 0 && <ol className="logged-set-list" aria-label={`Sets for ${name}`}>
        {sets.map((set) => (
          <li key={set.id} className="logged-set-row">
            {editing?.setId === set.id && editForm ? (
              <fieldset className="edit-set-fields">
                <legend className="sr-only">{`Edit set ${set.order + 1} of ${name}`}</legend>
                {usesReps(mode) && <label>Reps<input type="number" min="1" step="1" value={editForm.reps} onChange={(event) => props.onEditChange({ ...editForm, reps: event.target.value })} /></label>}
                {usesTime(mode) && <label>Seconds<input type="number" min="1" step="1" value={editForm.durationSeconds} onChange={(event) => props.onEditChange({ ...editForm, durationSeconds: event.target.value })} /></label>}
                {usesLoad(mode) && <label>Load ({unit})<input type="number" step="any" value={editForm.load} onChange={(event) => props.onEditChange({ ...editForm, load: event.target.value })} /></label>}
                <label>Rest after (sec)<input type="number" min="0" step="1" value={editForm.restAfterSeconds} onChange={(event) => props.onEditChange({ ...editForm, restAfterSeconds: event.target.value })} placeholder="Default" /></label>
                <button type="button" onClick={() => props.onEditSave(set)}>Save</button>
                <button type="button" onClick={props.onEditCancel}>Cancel</button>
              </fieldset>
            ) : <>
              <span className="set-number">{set.order + 1}</span>
              {set.reps !== undefined && <strong>{set.reps}<small> reps</small></strong>}
              {set.durationSeconds !== undefined && <strong>{set.durationSeconds}<small> sec</small></strong>}
              {set.loadAdjustmentKg !== undefined && <strong>{formatLoad(set.loadAdjustmentKg, unit)}</strong>}
              {props.newBestSetIds.includes(set.id) && <span className="new-best-badge">New best</span>}
              {set.restSecondsAfter !== undefined && set.restSecondsAfter > 0 && <small className="rest-override-note">Rest {formatTimer(set.restSecondsAfter)}</small>}
              {set.notes && <span className="set-notes">{set.notes}</span>}
              {!finished && <span className="set-actions"><button type="button" aria-label={`Edit set ${set.order + 1}`} onClick={() => props.onEditStart(set)}>Edit</button><button type="button" aria-label={`Delete set ${set.order + 1}`} onClick={() => props.onDeleteSet(set)}>×</button></span>}
            </>}
          </li>
        ))}
      </ol>}

      {!finished && props.hasRecentSet && <button className="recent-prefill-button" type="button" onClick={props.onPrefill}>Use last set values</button>}
      {!finished && <fieldset className="set-entry-form">
        <legend className="sr-only">{`${name} — new set`}</legend>
        {usesReps(mode) && <label>Reps<input inputMode="numeric" type="number" min="1" step="1" value={form.reps} onChange={(event) => props.onFormChange({ reps: event.target.value })} placeholder="0" /></label>}
        {usesTime(mode) && <div className="stopwatch-control"><label>Duration (sec)<input inputMode="numeric" type="number" min="1" step="1" value={stopwatchRunning ? Math.floor((clockNow - stopwatchStartedAt) / 1000).toString() : form.durationSeconds} onChange={(event) => props.onFormChange({ durationSeconds: event.target.value })} placeholder="0" /></label><button type="button" className="timer-button" onClick={props.onToggleStopwatch}>{stopwatchRunning ? 'Stop & use time' : 'Start stopwatch'}</button></div>}
        {usesLoad(mode) && <label>Load ({unit})<input inputMode="decimal" type="number" step="any" value={form.load} onChange={(event) => props.onFormChange({ load: event.target.value })} placeholder="+ / −" /></label>}
        <label>Rest after (sec)<input inputMode="numeric" type="number" min="0" step="1" value={form.restAfterSeconds} onChange={(event) => props.onFormChange({ restAfterSeconds: event.target.value })} placeholder={`${entry.defaultRestSeconds ?? defaultRestSeconds} default`} /></label>
        <label className="set-notes-input">Notes<input value={form.notes} onChange={(event) => props.onFormChange({ notes: event.target.value })} placeholder="Optional" /></label>
        <button type="button" disabled={busy} onClick={props.onAddSet}>Add set {sets.length + 1}</button>
      </fieldset>}
      {sets.length === 0 && !finished && <p className="recent-set-hint">Your first set will appear here. Entries are saved on this device.</p>}
    </article>
  )
}
