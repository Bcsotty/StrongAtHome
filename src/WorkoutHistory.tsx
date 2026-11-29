import { useEffect, useState, type FormEvent } from 'react'
import './history.css'
import type {
  ExerciseHistorySession,
  ExercisePersonalBests,
  LoadUnit,
  MeasurementMode,
  SetEntry,
  WorkoutDetail,
  WorkoutExercise,
  WorkoutSummary,
} from './domain/types'
import { formatLoad, fromKilograms, toKilograms } from './domain/units'
import { DomainValidationError } from './domain/validation'
import { useConfirm } from './ConfirmDialog'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

const usesReps = (mode: MeasurementMode) => mode === 'reps' || mode === 'reps-load'
const usesTime = (mode: MeasurementMode) => mode === 'time' || mode === 'time-load'
const usesLoad = (mode: MeasurementMode) => mode === 'reps-load' || mode === 'time-load'

export function formatHistoryDate(iso: string | undefined): string {
  const date = iso === undefined ? undefined : new Date(iso)
  if (!date || Number.isNaN(date.getTime())) return 'Unknown date'
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function formatDateTime(iso: string | undefined): string {
  const date = iso === undefined ? undefined : new Date(iso)
  if (!date || Number.isNaN(date.getTime())) return 'Unknown'
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function formatWorkoutDuration(totalSeconds: number | undefined): string | undefined {
  if (totalSeconds === undefined || !Number.isFinite(totalSeconds) || totalSeconds < 0) return undefined
  if (totalSeconds < 60) return 'Under 1 min'
  const minutes = Math.floor(totalSeconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}:${(minutes % 60).toString().padStart(2, '0')} h`
}

function formatSetDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder === 0 ? `${minutes} min` : `${minutes} min ${remainder} sec`
}

function formatClock(totalSeconds: number): string {
  return `${Math.floor(totalSeconds / 60)}:${(totalSeconds % 60).toString().padStart(2, '0')}`
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function elapsedSeconds(startedAt: string, completedAt: string | undefined): number | undefined {
  if (completedAt === undefined) return undefined
  const elapsed = Date.parse(completedAt) - Date.parse(startedAt)
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.floor(elapsed / 1000) : undefined
}

function summarizeNames(names: string[]): string {
  const shown = names.slice(0, 3).join(', ')
  return names.length > 3 ? `${shown} +${names.length - 3} more` : shown
}

function errorMessage(reason: unknown, fallback: string): string {
  return reason instanceof DomainValidationError ? reason.message : fallback
}

type AsyncState<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T }

/** Loads on mount and whenever `refreshKey` changes; keeps showing the last data while refreshing. */
function useAsyncData<T>(load: () => Promise<T>, refreshKey: number): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading' })
  useEffect(() => {
    let active = true
    load().then(
      (data) => { if (active) setState({ status: 'ready', data }) },
      () => { if (active) setState((current) => current.status === 'ready' ? current : { status: 'error' }) },
    )
    return () => { active = false }
  }, [refreshKey]) // `load` is intentionally omitted: callers pass a fresh closure each render.
  return state
}

type HistoryView =
  | { kind: 'list' }
  | { kind: 'detail'; workoutId: string }
  | { kind: 'exercise'; exerciseId: string; exerciseName: string }

function backLabel(previous: HistoryView | undefined): string {
  if (previous?.kind === 'detail') return 'Back to workout'
  if (previous?.kind === 'exercise') return 'Back to exercise history'
  return 'Back to history'
}

export function WorkoutHistory({ repository = workoutRepository, initialWorkoutId, onStartWorkout }: {
  repository?: WorkoutRepository
  initialWorkoutId?: string
  onStartWorkout?: () => void
}) {
  const [stack, setStack] = useState<HistoryView[]>(() => [initialWorkoutId ? { kind: 'detail', workoutId: initialWorkoutId } : { kind: 'list' }])
  const view = stack[stack.length - 1]
  const previous = stack.length > 1 ? stack[stack.length - 2] : undefined

  const push = (next: HistoryView) => setStack((current) => [...current, next])
  const goBack = () => setStack((current) => current.length > 1 ? current.slice(0, -1) : [{ kind: 'list' }])
  const goToList = () => setStack([{ kind: 'list' }])

  if (view.kind === 'detail') {
    return <WorkoutDetailView
      key={`detail-${stack.length}-${view.workoutId}`}
      repository={repository}
      workoutId={view.workoutId}
      backLabel={backLabel(previous)}
      onBack={goBack}
      onDeleted={goToList}
      onOpenExercise={(entry) => push({ kind: 'exercise', exerciseId: entry.exerciseId, exerciseName: entry.exerciseNameSnapshot })}
    />
  }
  if (view.kind === 'exercise') {
    return <ExerciseHistoryView
      key={`exercise-${stack.length}-${view.exerciseId}`}
      repository={repository}
      exerciseId={view.exerciseId}
      exerciseName={view.exerciseName}
      backLabel={backLabel(previous)}
      onBack={goBack}
      onOpenWorkout={(workoutId) => push({ kind: 'detail', workoutId })}
    />
  }
  return <HistoryList repository={repository} onOpenWorkout={(workoutId) => push({ kind: 'detail', workoutId })} onStartWorkout={onStartWorkout} />
}

function HistoryList({ repository, onOpenWorkout, onStartWorkout }: {
  repository: WorkoutRepository
  onOpenWorkout: (workoutId: string) => void
  onStartWorkout?: () => void
}) {
  const state = useAsyncData<WorkoutSummary[]>(() => repository.listCompletedWorkoutSummaries(), 0)

  return (
    <section className="catalog-view history-view" aria-labelledby="history-title">
      <p className="eyebrow">YOUR COMPLETED SESSIONS</p>
      <h1 id="history-title" className="history-title">History<span>.</span></h1>
      <p className="catalog-intro">Everything you have finished, newest first. It all stays on this device.</p>

      {state.status === 'loading' && <p className="catalog-empty" role="status">Loading your history…</p>}
      {state.status === 'error' && <p className="catalog-error" role="alert">Could not load your history. Please try again.</p>}
      {state.status === 'ready' && (state.data.length === 0 ? (
        <div className="catalog-empty-state">
          <span className="empty-glyph" aria-hidden="true">✳</span>
          <h2>No completed workouts yet</h2>
          <p>Finish a workout and it will show up here with every set you logged.</p>
          {onStartWorkout && <button className="save-button history-empty-action" type="button" onClick={onStartWorkout}>Start a workout</button>}
        </div>
      ) : (
        <ul className="history-list">
          {state.data.map(({ workout, exerciseNames, exerciseCount, setCount, durationSeconds }) => {
            const duration = formatWorkoutDuration(durationSeconds)
            return (
              <li key={workout.id}>
                <button className="history-card" type="button" onClick={() => onOpenWorkout(workout.id)}>
                  <span className="history-card-date">{formatHistoryDate(workout.completedAt)}</span>
                  <span className="history-card-title">{workout.name || 'Workout'}</span>
                  <span className="history-card-meta">
                    {duration && <span>{duration}</span>}
                    <span>{pluralize(exerciseCount, 'exercise')} · {pluralize(setCount, 'set')}</span>
                  </span>
                  {exerciseNames.length > 0 && <span className="history-card-names">{summarizeNames(exerciseNames)}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      ))}
    </section>
  )
}

function SetValues({ set, mode, unit }: { set: SetEntry; mode: MeasurementMode; unit: LoadUnit }) {
  return (
    <>
      {set.reps !== undefined && <span className="history-set-value">{pluralize(set.reps, 'rep')}</span>}
      {set.durationSeconds !== undefined && <span className="history-set-value">{formatSetDuration(set.durationSeconds)}</span>}
      {usesLoad(mode) && set.loadAdjustmentKg !== undefined && <span className="history-set-value history-set-load">{formatLoad(set.loadAdjustmentKg, unit)}</span>}
      {set.restSecondsAfter !== undefined && <span className="history-set-rest">Rest {formatClock(set.restSecondsAfter)}</span>}
    </>
  )
}

function roundedLoadText(valueKg: number | undefined, unit: LoadUnit): string {
  return valueKg === undefined ? '' : Number(fromKilograms(valueKg, unit).toFixed(2)).toString()
}

function SetEditor({ set, mode, unit, busy, error, onSave, onCancel }: {
  set: SetEntry
  mode: MeasurementMode
  unit: LoadUnit
  busy: boolean
  error: string
  onSave: (next: SetEntry) => void
  onCancel: () => void
}) {
  const initialLoad = roundedLoadText(set.loadAdjustmentKg, unit)
  const [reps, setReps] = useState(set.reps?.toString() ?? '')
  const [duration, setDuration] = useState(set.durationSeconds?.toString() ?? '')
  const [load, setLoad] = useState(initialLoad)
  const [rest, setRest] = useState(set.restSecondsAfter?.toString() ?? '')
  const [notes, setNotes] = useState(set.notes ?? '')

  function submit(event: FormEvent) {
    event.preventDefault()
    const rawLoad = load.trim()
    const rawRest = rest.trim()
    let loadAdjustmentKg: number | undefined
    if (usesLoad(mode) && rawLoad !== '') {
      // Keep the stored kilograms untouched unless the user actually changed the displayed value.
      loadAdjustmentKg = rawLoad === initialLoad ? set.loadAdjustmentKg : toKilograms(Number(rawLoad), unit)
    }
    onSave({
      ...set,
      reps: usesReps(mode) ? Number(reps) : undefined,
      durationSeconds: usesTime(mode) ? Number(duration) : undefined,
      loadAdjustmentKg,
      restSecondsAfter: rawRest === '' ? undefined : Number(rawRest),
      notes: notes.trim() || undefined,
    })
  }

  return (
    <form className="history-form" onSubmit={submit}>
      {usesReps(mode) && <label className="history-field"><span>Reps</span><input type="number" inputMode="numeric" step="1" value={reps} onChange={(event) => setReps(event.target.value)} /></label>}
      {usesTime(mode) && <label className="history-field"><span>Duration (seconds)</span><input type="number" inputMode="numeric" step="1" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>}
      {usesLoad(mode) && <>
        <label className="history-field"><span>Load adjustment ({unit})</span><input type="number" inputMode="decimal" step="any" value={load} onChange={(event) => setLoad(event.target.value)} /></label>
        <p className="history-hint">Positive adds weight; negative means assistance. Leave blank for none.</p>
      </>}
      <label className="history-field"><span>Rest after (seconds)</span><input type="number" inputMode="numeric" step="1" value={rest} onChange={(event) => setRest(event.target.value)} /></label>
      <label className="history-field"><span>Notes</span><textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      {error && <p className="form-errors" role="alert">{error}</p>}
      <div className="history-form-actions">
        <button className="cancel-button" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="save-button" type="submit" disabled={busy}>Save set</button>
      </div>
    </form>
  )
}

function WorkoutDetailView({ repository, workoutId, backLabel: backText, onBack, onDeleted, onOpenExercise }: {
  repository: WorkoutRepository
  workoutId: string
  backLabel: string
  onBack: () => void
  onDeleted: () => void
  onOpenExercise: (entry: WorkoutExercise) => void
}) {
  const [refreshKey, setRefreshKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [formError, setFormError] = useState('')
  const [editingDetails, setEditingDetails] = useState(false)
  const [editingSetId, setEditingSetId] = useState<string>()
  const [nameDraft, setNameDraft] = useState('')
  const [notesDraft, setNotesDraft] = useState('')
  const { confirm, dialog } = useConfirm()
  const state = useAsyncData<{ detail: WorkoutDetail | undefined; unit: LoadUnit }>(async () => {
    const [detail, preferences] = await Promise.all([repository.getWorkoutDetail(workoutId), repository.getPreferences()])
    return { detail, unit: preferences.loadUnit }
  }, refreshKey)

  async function perform(action: () => Promise<void>, fallback: string, report: (message: string) => void): Promise<boolean> {
    setBusy(true)
    setActionError('')
    setFormError('')
    try {
      await action()
      setRefreshKey((key) => key + 1)
      return true
    } catch (reason) {
      report(errorMessage(reason, fallback))
      return false
    } finally {
      setBusy(false)
    }
  }

  const backButton = <button className="back-link" type="button" onClick={onBack}><span aria-hidden="true">←</span> {backText}</button>

  if (state.status === 'loading') {
    return <section className="catalog-view history-view" aria-label="Workout detail">{backButton}<p className="catalog-empty" role="status">Loading workout…</p></section>
  }
  if (state.status === 'error' || !state.data.detail) {
    return (
      <section className="catalog-view history-view" aria-label="Workout detail">
        {backButton}
        <p className="catalog-error" role="alert">{state.status === 'error' ? 'Could not load this workout. Please try again.' : 'That workout could not be found.'}</p>
      </section>
    )
  }

  const { detail, unit } = state.data
  const { workout } = detail
  const title = workout.name || 'Workout'
  const duration = formatWorkoutDuration(elapsedSeconds(workout.startedAt, workout.completedAt))

  function startEditingDetails() {
    setNameDraft(workout.name ?? '')
    setNotesDraft(workout.notes ?? '')
    setFormError('')
    setEditingSetId(undefined)
    setEditingDetails(true)
  }

  async function saveDetails(event: FormEvent) {
    event.preventDefault()
    const saved = await perform(
      async () => { await repository.updateWorkoutDetails(workout.id, { name: nameDraft.trim() || undefined, notes: notesDraft.trim() || undefined }) },
      'Could not save these details. Please try again.',
      setFormError,
    )
    if (saved) setEditingDetails(false)
  }

  async function saveSet(next: SetEntry) {
    const saved = await perform(
      () => repository.updateSet(next),
      'Could not save this set. Please try again.',
      setFormError,
    )
    if (saved) setEditingSetId(undefined)
  }

  async function deleteSet(entry: WorkoutExercise, set: SetEntry, position: number) {
    if (!await confirm({ title: `Delete set ${position + 1} of ${entry.exerciseNameSnapshot}?`, message: 'This cannot be undone.', confirmLabel: 'Delete set', destructive: true })) return
    await perform(async () => {
      await repository.deleteSet(set.id)
      const remaining = await repository.listSets(entry.id)
      for (const [index, item] of remaining.entries()) {
        if (item.order !== index) await repository.updateSet({ ...item, order: index })
      }
    }, 'Could not delete this set. Please try again.', setActionError)
  }

  async function deleteWorkout() {
    if (!await confirm({ title: `Delete “${title}”?`, message: 'This workout and all of its exercises and sets will be deleted. This cannot be undone.', confirmLabel: 'Delete workout', destructive: true })) return
    const deleted = await perform(() => repository.deleteWorkout(workout.id), 'Could not delete this workout. Please try again.', setActionError)
    if (deleted) onDeleted()
  }

  return (
    <section className="catalog-view history-view" aria-labelledby="history-detail-title">
      {backButton}
      <p className="eyebrow">WORKOUT</p>
      <h1 id="history-detail-title" className="history-title">{title}</h1>
      {actionError && <p className="catalog-error" role="alert">{actionError}</p>}

      <dl className="history-facts">
        <div><dt>Started</dt><dd>{formatDateTime(workout.startedAt)}</dd></div>
        <div><dt>Completed</dt><dd>{formatDateTime(workout.completedAt)}</dd></div>
        {duration && <div><dt>Duration</dt><dd>{duration}</dd></div>}
      </dl>

      {editingDetails ? (
        <form className="history-form history-card-surface" onSubmit={(event) => void saveDetails(event)}>
          <label className="history-field"><span>Workout name</span><input type="text" value={nameDraft} maxLength={80} onChange={(event) => setNameDraft(event.target.value)} /></label>
          <label className="history-field"><span>Workout notes</span><textarea rows={3} value={notesDraft} onChange={(event) => setNotesDraft(event.target.value)} /></label>
          {formError && <p className="form-errors" role="alert">{formError}</p>}
          <div className="history-form-actions">
            <button className="cancel-button" type="button" disabled={busy} onClick={() => { setEditingDetails(false); setFormError('') }}>Cancel</button>
            <button className="save-button" type="submit" disabled={busy}>Save details</button>
          </div>
        </form>
      ) : <>
        {workout.notes && <div className="history-card-surface"><h2 className="history-subheading">Notes</h2><p className="history-notes">{workout.notes}</p></div>}
        <div className="history-actions">
          <button className="cancel-button" type="button" disabled={busy} onClick={startEditingDetails}>Edit workout details</button>
          <button className="cancel-button history-danger" type="button" disabled={busy} onClick={() => void deleteWorkout()}>Delete workout</button>
        </div>
      </>}

      <h2 className="history-section-title">Exercises</h2>
      {detail.exercises.length === 0 && <p className="catalog-empty">No exercises were logged in this workout.</p>}
      {detail.exercises.map(({ entry, sets }) => (
        <article className="exercise-card history-exercise" key={entry.id}>
          <h3 className="history-exercise-title">
            <button className="history-exercise-link" type="button" onClick={() => onOpenExercise(entry)}>{entry.exerciseNameSnapshot}</button>
          </h3>
          {entry.notes && <p className="history-notes">{entry.notes}</p>}
          {sets.length === 0 ? <p className="history-hint">No sets logged.</p> : (
            <ol className="history-sets">
              {sets.map((set, index) => (
                <li className="history-set" key={set.id}>
                  {editingSetId === set.id ? (
                    <SetEditor
                      set={set}
                      mode={entry.measurementModeSnapshot}
                      unit={unit}
                      busy={busy}
                      error={formError}
                      onSave={(next) => void saveSet(next)}
                      onCancel={() => { setEditingSetId(undefined); setFormError('') }}
                    />
                  ) : <>
                    <div className="history-set-row">
                      <span className="history-set-number" aria-hidden="true">{index + 1}</span>
                      <span className="history-set-values"><SetValues set={set} mode={entry.measurementModeSnapshot} unit={unit} /></span>
                      <span className="history-set-actions">
                        <button className="text-action" type="button" disabled={busy} aria-label={`Edit set ${index + 1} of ${entry.exerciseNameSnapshot}`} onClick={() => { setEditingDetails(false); setFormError(''); setEditingSetId(set.id) }}>Edit</button>
                        <button className="text-action history-danger" type="button" disabled={busy} aria-label={`Delete set ${index + 1} of ${entry.exerciseNameSnapshot}`} onClick={() => void deleteSet(entry, set, index)}>Delete</button>
                      </span>
                    </div>
                    {set.notes && <p className="history-set-notes">{set.notes}</p>}
                  </>}
                </li>
              ))}
            </ol>
          )}
        </article>
      ))}
      {dialog}
    </section>
  )
}

function ExerciseHistoryView({ repository, exerciseId, exerciseName, backLabel: backText, onBack, onOpenWorkout }: {
  repository: WorkoutRepository
  exerciseId: string
  exerciseName: string
  backLabel: string
  onBack: () => void
  onOpenWorkout: (workoutId: string) => void
}) {
  const state = useAsyncData<{ sessions: ExerciseHistorySession[]; bests: ExercisePersonalBests; unit: LoadUnit }>(async () => {
    const [sessions, bests, preferences] = await Promise.all([
      repository.getExerciseHistory(exerciseId),
      repository.getExercisePersonalBests(exerciseId),
      repository.getPreferences(),
    ])
    return { sessions, bests, unit: preferences.loadUnit }
  }, 0)

  return (
    <section className="catalog-view history-view" aria-labelledby="exercise-history-title">
      <button className="back-link" type="button" onClick={onBack}><span aria-hidden="true">←</span> {backText}</button>
      <p className="eyebrow">EXERCISE HISTORY</p>
      <h1 id="exercise-history-title" className="history-title">{exerciseName}</h1>

      {state.status === 'loading' && <p className="catalog-empty" role="status">Loading exercise history…</p>}
      {state.status === 'error' && <p className="catalog-error" role="alert">Could not load this exercise’s history. Please try again.</p>}
      {state.status === 'ready' && (state.data.sessions.length === 0 ? (
        <div className="catalog-empty-state"><h2>No completed sessions</h2><p>Sessions appear here once a workout that includes this exercise is finished.</p></div>
      ) : <>
        <BestsSummary bests={state.data.bests} unit={state.data.unit} />
        <h2 className="history-section-title">Sessions</h2>
        <ul className="history-list">
          {state.data.sessions.map(({ workout, entry, sets }) => (
            <li className="history-session exercise-card" key={entry.id}>
              <p className="history-card-date">{formatHistoryDate(workout.completedAt)}</p>
              <h3 className="history-exercise-title">
                <button className="history-exercise-link" type="button" onClick={() => onOpenWorkout(workout.id)}>{workout.name || 'Workout'}</button>
              </h3>
              {sets.length === 0 ? <p className="history-hint">No sets logged.</p> : (
                <ol className="history-sets">
                  {sets.map((set, index) => (
                    <li className="history-set" key={set.id}>
                      <div className="history-set-row">
                        <span className="history-set-number" aria-hidden="true">{index + 1}</span>
                        <span className="history-set-values"><SetValues set={set} mode={entry.measurementModeSnapshot} unit={state.data.unit} /></span>
                      </div>
                      {set.notes && <p className="history-set-notes">{set.notes}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      </>)}
    </section>
  )
}

function BestsSummary({ bests, unit }: { bests: ExercisePersonalBests; unit: LoadUnit }) {
  const rows: [string, string][] = []
  if (bests.completedSetCount !== undefined) rows.push(['Completed sets', bests.completedSetCount.toString()])
  if (bests.maxReps !== undefined) rows.push(['Most reps in a set', pluralize(bests.maxReps, 'rep')])
  if (bests.totalReps !== undefined) rows.push(['Total reps', pluralize(bests.totalReps, 'rep')])
  if (bests.longestDurationSeconds !== undefined) rows.push(['Longest set', formatSetDuration(bests.longestDurationSeconds)])
  if (bests.totalDurationSeconds !== undefined) rows.push(['Total time', formatSetDuration(bests.totalDurationSeconds)])
  if (bests.greatestLoadAdjustmentKg !== undefined) rows.push(['Greatest load adjustment', formatLoad(bests.greatestLoadAdjustmentKg, unit)])
  return (
    <section className="history-card-surface" aria-labelledby="history-bests-title">
      <h2 id="history-bests-title" className="history-subheading">Logged bests</h2>
      <dl className="history-bests">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  )
}
