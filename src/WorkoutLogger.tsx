import { useEffect, useState } from 'react'
import { nowIso } from './domain/ids'
import type { Exercise, ExercisePersonalBests, LoadUnit, SetEntry, Workout, WorkoutExercise } from './domain/types'
import { formatLoadInput, parseLoadInput } from './domain/loadInput'
import { stopwatchStorageKey } from './domain/timers'
import { MAX_DEFAULT_REST_SECONDS } from './domain/validation'
import { displayWorkoutName } from './domain/workoutNames'
import { useConfirm } from './ConfirmDialog'
import { ExercisePicker } from './ExercisePicker'
import { usesLoad, usesReps, usesTime } from './measurement'
import { emptySet, toSetForm, type SetForm } from './setForm'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import { WorkoutExerciseCard } from './WorkoutExerciseCard'

export function WorkoutLogger({ repository = workoutRepository, onExit }: {
  repository?: WorkoutRepository
  onExit: () => void
}) {
  const [activeWorkout, setActiveWorkout] = useState<Workout>()
  const [workoutExercises, setWorkoutExercises] = useState<WorkoutExercise[]>([])
  const [unit, setUnit] = useState<LoadUnit>('kg')
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(90)
  const [defaultRestDraft, setDefaultRestDraft] = useState<string>()
  const [setForms, setSetForms] = useState<Record<string, SetForm>>({})
  const [setsByExercise, setSetsByExercise] = useState<Record<string, SetEntry[]>>({})
  const [recentSets, setRecentSets] = useState<Record<string, SetEntry | undefined>>({})
  const [personalBests, setPersonalBests] = useState<Record<string, ExercisePersonalBests>>({})
  const [newBestSetIds, setNewBestSetIds] = useState<string[]>([])
  const [editingSetId, setEditingSetId] = useState<string>()
  const [editingSetForm, setEditingSetForm] = useState<SetForm>(emptySet)
  const [workoutName, setWorkoutName] = useState('')
  const [workoutNotes, setWorkoutNotes] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stopwatchStartedAt, setStopwatchStartedAt] = useState<Record<string, number>>({})
  const [clockNow, setClockNow] = useState(Date.now())
  const [pickerOpen, setPickerOpen] = useState(false)
  // Exercises whose repository writes are still pending. Separate from 'busy' so a slow add never disables the UI.
  const [addingExerciseIds, setAddingExerciseIds] = useState<string[]>([])
  const { confirm, prompt, dialog } = useConfirm()

  async function loadWorkout(workout: Workout) {
    const [entries, preferences] = await Promise.all([
      repository.listWorkoutExercises(workout.id),
      repository.getPreferences(),
    ])
    const exerciseSets = await Promise.all(entries.map(async (entry) => [entry.id, await repository.listSets(entry.id)] as const))
    const recent = await Promise.all(entries.map(async (entry) => [entry.exerciseId, await repository.getRecentSetForExercise(entry.exerciseId)] as const))
    const bests = await Promise.all(entries.map(async (entry) => [entry.exerciseId, await repository.getExercisePersonalBests(entry.exerciseId)] as const))
    setActiveWorkout(workout)
    setWorkoutName(workout.name ?? '')
    setWorkoutNotes(workout.notes ?? '')
    setWorkoutExercises(entries)
    setSetsByExercise(Object.fromEntries(exerciseSets))
    setRecentSets(Object.fromEntries(recent))
    setSetForms(Object.fromEntries(entries.map((entry) => {
      const nextTarget = entry.targetSets?.[(exerciseSets.find(([id]) => id === entry.id)?.[1].length ?? 0)]
      return [entry.id, nextTarget ? {
        reps: nextTarget.reps?.toString() ?? '',
        durationSeconds: nextTarget.durationSeconds?.toString() ?? '',
        load: formatLoadInput(nextTarget.loadAdjustmentKg, preferences.loadUnit),
        notes: '',
        restAfterSeconds: nextTarget.restSecondsAfter?.toString() ?? '',
      } : emptySet]
    })))
    setUnit(preferences.loadUnit)
    setDefaultRestSeconds(preferences.defaultRestSeconds ?? 90)
    setPersonalBests(Object.fromEntries(bests))
    const restoredStopwatches: Record<string, number> = {}
    for (const entry of entries) {
      try {
        const startedAt = Number(localStorage.getItem(stopwatchStorageKey(entry.id)))
        if (Number.isFinite(startedAt) && startedAt > 0) restoredStopwatches[entry.id] = startedAt
      } catch {
        // Stopwatch persistence is best-effort; workout records remain in IndexedDB.
      }
    }
    setStopwatchStartedAt(restoredStopwatches)
  }

  useEffect(() => {
    void (async () => {
      try {
        await repository.ensureStarterExercises() // The exercise picker reads the catalog, so seed it first.
        const [workout, preferences] = await Promise.all([repository.getActiveWorkout(), repository.getPreferences()])
        setUnit(preferences.loadUnit)
        setDefaultRestSeconds(preferences.defaultRestSeconds ?? 90)
        if (workout) await loadWorkout(workout)
      } catch {
        setError('Could not load workout data. Please try again.')
      } finally {
        setLoading(false)
      }
    })()
  }, [repository])

  // The dashboard on Home is the only place to start a workout; with none active there is nothing to show here.
  useEffect(() => {
    if (!loading && !activeWorkout && !error) onExit()
  }, [loading, activeWorkout, error, onExit])

  useEffect(() => {
    if (Object.keys(stopwatchStartedAt).length === 0) return
    const interval = window.setInterval(() => {
      setClockNow(Date.now())
    }, 250)
    return () => window.clearInterval(interval)
  }, [stopwatchStartedAt])

  async function saveWorkoutDetails(): Promise<boolean> {
    if (!activeWorkout) return false
    try {
      const updated = await repository.updateWorkoutDetails(activeWorkout.id, {
        name: workoutName.trim() || undefined,
        notes: workoutNotes.trim() || undefined,
      })
      setActiveWorkout(updated)
      setError('Workout details saved.')
      return true
    } catch {
      setError('Could not save workout details.')
      return false
    }
  }

  async function addExercises(selected: Exercise[]) {
    if (!activeWorkout || selected.length === 0) return
    const ids = selected.map((exercise) => exercise.id)
    setAddingExerciseIds((current) => [...current, ...ids])
    try {
      await saveAddedExercises(activeWorkout, selected)
    } finally {
      setAddingExerciseIds((current) => current.filter((id) => !ids.includes(id)))
    }
  }

  async function saveAddedExercises(workout: Workout, selected: Exercise[]) {
    setError('')
    const added: WorkoutExercise[] = []
    let failed = false
    try {
      for (const exercise of selected) {
        added.push(await repository.addExerciseToWorkout({
          workoutId: workout.id,
          exerciseId: exercise.id,
          order: workoutExercises.length + added.length,
        }))
      }
    } catch {
      failed = true
    }
    if (added.length > 0) {
      setWorkoutExercises((current) => [...current, ...added])
      setSetsByExercise((current) => ({ ...current, ...Object.fromEntries(added.map((entry) => [entry.id, []])) }))
      setSetForms((current) => ({ ...current, ...Object.fromEntries(added.map((entry) => {
        const firstTarget = entry.targetSets?.[0]
        return [entry.id, firstTarget ? {
          reps: firstTarget.reps?.toString() ?? '',
          durationSeconds: firstTarget.durationSeconds?.toString() ?? '',
          load: formatLoadInput(firstTarget.loadAdjustmentKg, unit),
          notes: '',
          restAfterSeconds: firstTarget.restSecondsAfter?.toString() ?? '',
        } : emptySet]
      })) }))
    }
    if (!failed) {
      setError(added.length === 1 ? 'Exercise added.' : `${added.length} exercises added.`)
    } else if (added.length === 0) {
      setError('Could not add that exercise. Please try again.')
    } else {
      const failedName = selected[added.length].name
      setError(`Added ${added.length} of ${selected.length} exercises. ${failedName} could not be added. Please try again.`)
    }
    for (const entry of added) void loadExerciseHistory(entry)
  }

  // Optional enrichment (last set, personal bests). Runs after the section is usable so it never
  // blocks set entry, never reports failures, and never overwrites newer state.
  async function loadExerciseHistory(entry: WorkoutExercise) {
    try {
      const [recent, bests] = await Promise.all([
        repository.getRecentSetForExercise(entry.exerciseId),
        repository.getExercisePersonalBests(entry.exerciseId),
      ])
      setRecentSets((current) => entry.exerciseId in current ? current : { ...current, [entry.exerciseId]: recent })
      setPersonalBests((current) => {
        const live = current[entry.exerciseId]
        if (!live) return { ...current, [entry.exerciseId]: bests }
        // A set was saved before history arrived: keep the larger best for each metric.
        const larger = (a?: number, b?: number) => a === undefined || b === undefined ? a ?? b : Math.max(a, b)
        return {
          ...current,
          [entry.exerciseId]: {
            ...bests,
            maxReps: larger(bests.maxReps, live.maxReps),
            longestDurationSeconds: larger(bests.longestDurationSeconds, live.longestDurationSeconds),
            greatestLoadAdjustmentKg: larger(bests.greatestLoadAdjustmentKg, live.greatestLoadAdjustmentKg),
          },
        }
      })
    } catch {
      // History is optional; the section stays fully usable without it.
    }
  }

  function prefillFromRecent(entry: WorkoutExercise) {
    const recent = recentSets[entry.exerciseId]
    if (!recent) return
    setSetForms((current) => ({ ...current, [entry.id]: toSetForm(recent, unit) }))
    setError(`Prefilled from your last completed ${entry.exerciseNameSnapshot} set. Review before saving.`)
  }

  // `existing` is the set being edited: an unchanged load text keeps its stored kilograms exactly.
  function buildSetDraft(form: SetForm, entry: WorkoutExercise, order: number, existing?: SetEntry) {
    const rawRest = form.restAfterSeconds.trim()
    return {
      workoutExerciseId: entry.id,
      order,
      reps: usesReps(entry.measurementModeSnapshot) ? Number(form.reps) : undefined,
      durationSeconds: usesTime(entry.measurementModeSnapshot) ? Number(form.durationSeconds) : undefined,
      loadAdjustmentKg: usesLoad(entry.measurementModeSnapshot)
        ? parseLoadInput(form.load, formatLoadInput(existing?.loadAdjustmentKg, unit), existing?.loadAdjustmentKg, unit)
        : undefined,
      notes: form.notes.trim() || undefined,
      restSecondsAfter: rawRest === '' ? undefined : Number(rawRest),
    }
  }

  function getNewBestLabels(entry: WorkoutExercise, set: SetEntry): string[] {
    const bests = personalBests[entry.exerciseId] ?? {}
    const labels: string[] = []
    if (set.reps !== undefined && set.reps > (bests.maxReps ?? 0)) labels.push('Most reps')
    if (set.durationSeconds !== undefined && set.durationSeconds > (bests.longestDurationSeconds ?? 0)) labels.push('Longest time')
    if (set.loadAdjustmentKg !== undefined && set.loadAdjustmentKg > (bests.greatestLoadAdjustmentKg ?? Number.NEGATIVE_INFINITY)) labels.push('Highest load adjustment')
    return labels
  }

  async function saveSet(entry: WorkoutExercise) {
    let form = setForms[entry.id] ?? emptySet
    const stopwatchStart = stopwatchStartedAt[entry.id]
    if (usesTime(entry.measurementModeSnapshot) && stopwatchStart !== undefined) {
      form = { ...form, durationSeconds: Math.max(1, Math.floor((Date.now() - stopwatchStart) / 1000)).toString() }
      setSetForms((current) => ({ ...current, [entry.id]: form }))
      setStopwatchStartedAt((current) => {
        const remaining = { ...current }
        delete remaining[entry.id]
        return remaining
      })
      try { localStorage.removeItem(stopwatchStorageKey(entry.id)) } catch { /* best effort */ }
    }
    const setIndex = setsByExercise[entry.id]?.length ?? 0
    const draft = buildSetDraft(form, entry, setIndex)
    draft.restSecondsAfter = draft.restSecondsAfter ?? entry.defaultRestSeconds ?? defaultRestSeconds
    if (entry.targetSets && setIndex === entry.targetSets.length - 1) draft.restSecondsAfter = 0
    setBusy(true)
    setError('')
    try {
      const saved = await repository.saveSet(draft)
      setSetsByExercise((current) => ({ ...current, [entry.id]: [...(current[entry.id] ?? []), saved] }))
      const nextTarget = entry.targetSets?.[setIndex + 1]
      setSetForms((current) => ({ ...current, [entry.id]: nextTarget ? {
        reps: nextTarget.reps?.toString() ?? '',
        durationSeconds: nextTarget.durationSeconds?.toString() ?? '',
        load: formatLoadInput(nextTarget.loadAdjustmentKg, unit),
        notes: '',
        restAfterSeconds: nextTarget.restSecondsAfter?.toString() ?? '',
      } : emptySet }))
      setStopwatchStartedAt((current) => {
        const remaining = { ...current }
        delete remaining[entry.id]
        return remaining
      })
      const newBests = getNewBestLabels(entry, saved)
      if (newBests.length) setNewBestSetIds((current) => [...current, saved.id])
      setPersonalBests((current) => ({
        ...current,
        [entry.exerciseId]: {
          completedSetCount: current[entry.exerciseId]?.completedSetCount,
          totalReps: current[entry.exerciseId]?.totalReps,
          totalDurationSeconds: current[entry.exerciseId]?.totalDurationSeconds,
          maxReps: Math.max(current[entry.exerciseId]?.maxReps ?? 0, saved.reps ?? 0) || current[entry.exerciseId]?.maxReps,
          longestDurationSeconds: Math.max(current[entry.exerciseId]?.longestDurationSeconds ?? 0, saved.durationSeconds ?? 0) || current[entry.exerciseId]?.longestDurationSeconds,
          greatestLoadAdjustmentKg: saved.loadAdjustmentKg === undefined
            ? current[entry.exerciseId]?.greatestLoadAdjustmentKg
            : Math.max(current[entry.exerciseId]?.greatestLoadAdjustmentKg ?? Number.NEGATIVE_INFINITY, saved.loadAdjustmentKg),
        },
      }))
      setError(newBests.length ? `Logged best: ${newBests.join(', ')}.` : 'Set saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this set. Check the entries and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function updateSet(entry: WorkoutExercise, existing: SetEntry) {
    setBusy(true)
    setError('')
    try {
      const draft = buildSetDraft(editingSetForm, entry, existing.order, existing)
      draft.restSecondsAfter = draft.restSecondsAfter ?? entry.defaultRestSeconds ?? defaultRestSeconds
      const updated: SetEntry = { ...existing, ...draft, updatedAt: nowIso() }
      await repository.updateSet(updated)
      setSetsByExercise((current) => ({
        ...current,
        [entry.id]: (current[entry.id] ?? []).map((set) => set.id === updated.id ? updated : set),
      }))
      setEditingSetId(undefined)
      setError('Set updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this set. Check the entries and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function saveRestDefault(value: string) {
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_DEFAULT_REST_SECONDS) {
      setDefaultRestDraft(undefined)
      setError(`Default rest must be a whole number of seconds from 0 to ${MAX_DEFAULT_REST_SECONDS}.`)
      return
    }
    try {
      await repository.saveDefaultRestSeconds(parsed)
      setDefaultRestSeconds(parsed)
      setError('Default rest saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the rest default.')
    } finally {
      setDefaultRestDraft((draft) => draft === value ? undefined : draft)
    }
  }

  async function saveAsTemplate() {
    if (!activeWorkout) return
    const name = await prompt({ title: 'Save as template', message: 'Name this workout template so you can start it again later.', label: 'Template name', defaultValue: workoutName.trim() || 'Workout template', confirmLabel: 'Save template' })
    if (!name?.trim()) return
    try {
      const template = await repository.createTemplateFromWorkout(activeWorkout.id, name)
      setError(`Template “${template.name}” saved.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this workout as a template.')
    }
  }

  function startStopwatch(entry: WorkoutExercise, currentValue: string) {
    const baseMilliseconds = Math.max(0, Number(currentValue) || 0) * 1000
    const startedAt = Date.now() - baseMilliseconds
    setStopwatchStartedAt((current) => ({ ...current, [entry.id]: startedAt }))
    try { localStorage.setItem(stopwatchStorageKey(entry.id), startedAt.toString()) } catch { /* best effort */ }
  }

  function stopStopwatch(entry: WorkoutExercise) {
    const startedAt = stopwatchStartedAt[entry.id]
    if (startedAt === undefined) return
    const elapsedSeconds = Math.max(1, Math.floor((Date.now() - startedAt) / 1000))
    setSetForms((current) => ({ ...current, [entry.id]: { ...(current[entry.id] ?? emptySet), durationSeconds: elapsedSeconds.toString() } }))
    setStopwatchStartedAt((current) => {
      const remaining = { ...current }
      delete remaining[entry.id]
      return remaining
    })
    try { localStorage.removeItem(stopwatchStorageKey(entry.id)) } catch { /* best effort */ }
  }

  async function deleteSet(entry: WorkoutExercise, set: SetEntry) {
    if (!await confirm({ title: 'Remove this set?', message: 'This set will be removed from the workout.', confirmLabel: 'Remove set', destructive: true })) return
    try {
      const reordered = await repository.deleteSetAndRenumber(set.id)
      setSetsByExercise((current) => ({ ...current, [entry.id]: reordered }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove this set.')
    }
  }

  async function removeExercise(entry: WorkoutExercise) {
    if (!await confirm({ title: `Remove ${entry.exerciseNameSnapshot}?`, message: 'The exercise and all of its sets will be removed from this workout.', confirmLabel: 'Remove exercise', destructive: true })) return
    try {
      await repository.removeWorkoutExercise(entry.id)
      const remaining = workoutExercises.filter((item) => item.id !== entry.id)
      const reordered = await repository.reorderWorkoutExercises(activeWorkout!.id, remaining.map((item) => item.id))
      setWorkoutExercises(reordered)
      setSetsByExercise((current) => {
        const remaining = { ...current }
        delete remaining[entry.id]
        return remaining
      })
      setSetForms((current) => {
        const remaining = { ...current }
        delete remaining[entry.id]
        return remaining
      })
      setStopwatchStartedAt((current) => {
        const remaining = { ...current }
        delete remaining[entry.id]
        return remaining
      })
      try { localStorage.removeItem(stopwatchStorageKey(entry.id)) } catch { /* best effort */ }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove this exercise from the workout.')
    }
  }

  async function moveExercise(entry: WorkoutExercise, direction: -1 | 1) {
    const from = workoutExercises.findIndex((item) => item.id === entry.id)
    const to = from + direction
    if (to < 0 || to >= workoutExercises.length) return
    const reordered = [...workoutExercises]
    ;[reordered[from], reordered[to]] = [reordered[to], reordered[from]]
    try {
      const next = await repository.reorderWorkoutExercises(activeWorkout!.id, reordered.map((item) => item.id))
      setWorkoutExercises(next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reorder exercises.')
    }
  }

  async function finishWorkout() {
    if (!activeWorkout) return
    if (Object.keys(stopwatchStartedAt).length > 0) {
      setError('Stop and save the running timed set before finishing this workout.')
      return
    }
    if (workoutExercises.length === 0) {
      setError('Add at least one exercise before finishing this workout.')
      return
    }
    const emptyExercise = workoutExercises.find((entry) => (setsByExercise[entry.id] ?? []).length === 0)
    if (emptyExercise) {
      setError(`Record at least one set for ${emptyExercise.exerciseNameSnapshot}, or remove it before finishing.`)
      return
    }
    if (!await confirm({ title: 'Finish this workout?', message: 'Your workout will be saved to this device and marked as complete.', confirmLabel: 'Finish workout' })) return
    try {
      if (!await saveWorkoutDetails()) return
      const completed = await repository.completeWorkout(activeWorkout.id)
      setActiveWorkout(completed)
      const bests = await Promise.all(workoutExercises.map(async (entry) => [entry.exerciseId, await repository.getExercisePersonalBests(entry.exerciseId)] as const))
      setPersonalBests(Object.fromEntries(bests))
      setError('Workout finished and saved on this device.')
    } catch {
      setError('Could not finish the workout. Your current session is still saved.')
    }
  }

  if (loading) return <section className="workout-view"><p className="catalog-empty">Loading workout…</p></section>

  if (!activeWorkout) {
    // Nothing to log: the Home dashboard starts workouts, so the effect above sends the user back there.
    return (
      <section className="workout-view">
        {error ? <><p className="catalog-error" role="alert">{error}</p><button className="back-link" type="button" onClick={onExit}>← Home</button></> : <p className="catalog-empty" role="status">Opening Home…</p>}
      </section>
    )
  }

  const finished = activeWorkout.completedAt !== undefined
  return (
    <section className="workout-view" aria-labelledby="workout-title">
      <div className="workout-heading">
        <button className="back-link" type="button" onClick={onExit}>← Home</button>
        <span className={`workout-status${finished ? ' finished' : ''}`}>{finished ? 'Completed' : 'In progress'}</span>
      </div>
      <p className="eyebrow">{finished ? 'SESSION COMPLETE' : 'YOUR ACTIVE SESSION'}</p>
      <h1 id="workout-title">{finished ? displayWorkoutName(activeWorkout) : 'Let’s get to it'}<span>.</span></h1>
      <p className="workout-started">Started {new Date(activeWorkout.startedAt).toLocaleString()}</p>

      <div className="workout-details-card">
        <label className="form-label">Workout name <span className="optional-label">Optional</span>
          <input disabled={finished} maxLength={80} value={workoutName} onChange={(event) => setWorkoutName(event.target.value)} placeholder="Give this session a name" />
        </label>
        <label className="form-label">Workout notes <span className="optional-label">Optional</span>
          <textarea disabled={finished} rows={2} maxLength={1000} value={workoutNotes} onChange={(event) => setWorkoutNotes(event.target.value)} placeholder="How are you feeling? Anything to remember?" />
        </label>
        {!finished && <div className="rest-default-control">
          <label className="form-label">Default rest between sets <span className="optional-label">seconds</span>
            <input aria-label="Default rest seconds" type="number" min="0" max={MAX_DEFAULT_REST_SECONDS} step="1" value={defaultRestDraft ?? defaultRestSeconds} onChange={(event) => setDefaultRestDraft(event.target.value)} onBlur={(event) => void saveRestDefault(event.target.value)} />
          </label>
          <p>Leave a set’s override blank to use this default.</p>
        </div>}
        {!finished && <button className="text-action workout-save-details" type="button" onClick={() => void saveWorkoutDetails()}>Save details</button>}
      </div>

      {workoutExercises.length > 0 && <button className="template-save-button" type="button" onClick={() => void saveAsTemplate()}>Save workout as template</button>}

      {!finished && (
        <div className="add-workout-exercise">
          <button type="button" className="secondary-action add-exercises-button" onClick={() => setPickerOpen(true)}>Add exercises</button>
        </div>
      )}

      {workoutExercises.length === 0 ? (
        <div className="catalog-empty-state"><span className="empty-glyph" aria-hidden="true">＋</span><h2>No exercises yet</h2><p>Add movements from your library to begin logging sets.</p></div>
      ) : (
        <div className="workout-exercise-list">
          {workoutExercises.map((entry, index) => (
            <WorkoutExerciseCard
              key={entry.id}
              entry={entry}
              index={index}
              count={workoutExercises.length}
              finished={finished}
              unit={unit}
              defaultRestSeconds={defaultRestSeconds}
              busy={busy}
              sets={setsByExercise[entry.id] ?? []}
              form={setForms[entry.id] ?? emptySet}
              bests={personalBests[entry.exerciseId] ?? {}}
              hasRecentSet={recentSets[entry.exerciseId] !== undefined}
              newBestSetIds={newBestSetIds}
              editing={editingSetId !== undefined && (setsByExercise[entry.id] ?? []).some((set) => set.id === editingSetId) ? { setId: editingSetId, form: editingSetForm } : undefined}
              stopwatchStartedAt={stopwatchStartedAt[entry.id]}
              clockNow={clockNow}
              onMove={(direction) => void moveExercise(entry, direction)}
              onRemove={() => void removeExercise(entry)}
              onFormChange={(patch) => setSetForms((current) => ({ ...current, [entry.id]: { ...(current[entry.id] ?? emptySet), ...patch } }))}
              onPrefill={() => prefillFromRecent(entry)}
              onAddSet={() => void saveSet(entry)}
              onToggleStopwatch={() => stopwatchStartedAt[entry.id] === undefined ? startStopwatch(entry, (setForms[entry.id] ?? emptySet).durationSeconds) : stopStopwatch(entry)}
              onEditStart={(set) => { setEditingSetId(set.id); setEditingSetForm(toSetForm(set, unit)) }}
              onEditChange={setEditingSetForm}
              onEditCancel={() => setEditingSetId(undefined)}
              onEditSave={(set) => void updateSet(entry, set)}
              onDeleteSet={(set) => void deleteSet(entry, set)}
            />
          ))}
        </div>
      )}

      {error && <p className="workout-message" role="status">{error}</p>}
      {!finished && <button type="button" className="finish-workout-button" onClick={() => void finishWorkout()}>Finish workout</button>}
      {pickerOpen && (
        <ExercisePicker repository={repository} disabledExerciseIds={[...workoutExercises.map((entry) => entry.exerciseId), ...addingExerciseIds]} onAdd={(exercises) => void addExercises(exercises)} onClose={() => setPickerOpen(false)} />
      )}
      {dialog}
    </section>
  )
}
