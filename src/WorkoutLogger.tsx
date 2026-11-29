import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { nowIso } from './domain/ids'
import type { Exercise, ExercisePersonalBests, LoadUnit, MeasurementMode, SetEntry, Workout, WorkoutExercise, WorkoutTemplate } from './domain/types'
import { fromKilograms, toKilograms, formatLoad } from './domain/units'
import { stopwatchStorageKey } from './domain/timers'
import { MAX_DEFAULT_REST_SECONDS } from './domain/validation'
import { useConfirm } from './ConfirmDialog'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

interface SetForm {
  reps: string
  durationSeconds: string
  load: string
  notes: string
  restAfterSeconds: string
}

const emptySet: SetForm = { reps: '', durationSeconds: '', load: '', notes: '', restAfterSeconds: '' }
const usesReps = (mode: MeasurementMode) => mode === 'reps' || mode === 'reps-load'
const usesTime = (mode: MeasurementMode) => mode === 'time' || mode === 'time-load'
const usesLoad = (mode: MeasurementMode) => mode === 'reps-load' || mode === 'time-load'

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function toSetForm(entry: SetEntry, unit: LoadUnit): SetForm {
  return {
    reps: entry.reps?.toString() ?? '',
    durationSeconds: entry.durationSeconds?.toString() ?? '',
    load: entry.loadAdjustmentKg === undefined ? '' : fromKilograms(entry.loadAdjustmentKg, unit).toString(),
    notes: entry.notes ?? '',
    restAfterSeconds: entry.restSecondsAfter?.toString() ?? '',
  }
}

export function WorkoutLogger({ repository = workoutRepository, onExit }: {
  repository?: WorkoutRepository
  onExit: () => void
}) {
  const [activeWorkout, setActiveWorkout] = useState<Workout>()
  const [workoutExercises, setWorkoutExercises] = useState<WorkoutExercise[]>([])
  const [exerciseOptions, setExerciseOptions] = useState<Exercise[]>([])
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [unit, setUnit] = useState<LoadUnit>('kg')
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(90)
  const [defaultRestDraft, setDefaultRestDraft] = useState<string>()
  const [newWorkoutName, setNewWorkoutName] = useState('')
  const [selectedExerciseId, setSelectedExerciseId] = useState('')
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
        load: nextTarget.loadAdjustmentKg === undefined ? '' : fromKilograms(nextTarget.loadAdjustmentKg, preferences.loadUnit).toString(),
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
        await repository.ensureStarterExercises()
        const [workout, exercises, preferences, savedTemplates] = await Promise.all([
          repository.getActiveWorkout(),
          repository.listExercises(),
          repository.getPreferences(),
          repository.listTemplates(),
        ])
        setExerciseOptions(exercises)
        setSelectedExerciseId(exercises[0]?.id ?? '')
        setUnit(preferences.loadUnit)
        setDefaultRestSeconds(preferences.defaultRestSeconds ?? 90)
        setTemplates(savedTemplates)
        if (workout) {
          const currentEntries = await repository.listWorkoutExercises(workout.id)
          const addedExerciseIds = new Set(currentEntries.map((entry) => entry.exerciseId))
          setSelectedExerciseId(exercises.find((exercise) => !addedExerciseIds.has(exercise.id))?.id ?? '')
          await loadWorkout(workout)
        }
      } catch {
        setError('Could not load workout data. Please try again.')
      } finally {
        setLoading(false)
      }
    })()
  }, [repository])

  useEffect(() => {
    if (Object.keys(stopwatchStartedAt).length === 0) return
    const interval = window.setInterval(() => {
      setClockNow(Date.now())
    }, 250)
    return () => window.clearInterval(interval)
  }, [stopwatchStartedAt])

  const selectedExercise = useMemo(
    () => exerciseOptions.find((exercise) => exercise.id === selectedExerciseId),
    [exerciseOptions, selectedExerciseId],
  )
  const availableExerciseOptions = useMemo(() => {
    const addedIds = new Set(workoutExercises.map((entry) => entry.exerciseId))
    return exerciseOptions.filter((exercise) => !addedIds.has(exercise.id))
  }, [exerciseOptions, workoutExercises])

  async function startWorkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const workout = selectedTemplateId
        ? await repository.startWorkoutFromTemplate(selectedTemplateId, newWorkoutName)
        : await repository.startOrResumeWorkout(newWorkoutName)
      setActiveWorkout(workout)
      setWorkoutName(workout.name ?? '')
      setWorkoutNotes(workout.notes ?? '')
      try {
        await loadWorkout(workout)
      } catch {
        // Keep the already-created session accessible even if loading optional details fails.
        setError('Workout started and saved. Some previous details could not be loaded; your new entries can still be recorded.')
      }
    } catch (reason) {
      setError(reason instanceof Error ? `Could not start the workout: ${reason.message}` : 'Could not start the workout. Please try again.')
    } finally {
      setBusy(false)
    }
  }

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

  async function addExercise() {
    if (!activeWorkout || !selectedExercise) return
    setBusy(true)
    setError('')
    let entry: WorkoutExercise
    try {
      entry = await repository.addExerciseToWorkout({
        workoutId: activeWorkout.id,
        exerciseId: selectedExercise.id,
        order: workoutExercises.length,
      })
      setWorkoutExercises((current) => [...current, entry])
      setSetsByExercise((current) => ({ ...current, [entry.id]: [] }))
      const nextExercise = exerciseOptions.find((exercise) => exercise.id !== entry.exerciseId && !workoutExercises.some((existing) => existing.exerciseId === exercise.id))
      setSelectedExerciseId(nextExercise?.id ?? '')
      const firstTarget = entry.targetSets?.[0]
      setSetForms((current) => ({ ...current, [entry.id]: firstTarget ? {
        reps: firstTarget.reps?.toString() ?? '',
        durationSeconds: firstTarget.durationSeconds?.toString() ?? '',
        load: firstTarget.loadAdjustmentKg === undefined ? '' : fromKilograms(firstTarget.loadAdjustmentKg, unit).toString(),
        notes: '',
        restAfterSeconds: firstTarget.restSecondsAfter?.toString() ?? '',
      } : emptySet }))
      setError('Exercise added.')
    } catch {
      setError('Could not add that exercise. Please try again.')
      setBusy(false)
      return
    }
    setBusy(false)
    void loadExerciseHistory(entry)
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

  function buildSetDraft(form: SetForm, entry: WorkoutExercise, order: number) {
    const rawLoad = form.load.trim()
    const rawRest = form.restAfterSeconds.trim()
    return {
      workoutExerciseId: entry.id,
      order,
      reps: usesReps(entry.measurementModeSnapshot) ? Number(form.reps) : undefined,
      durationSeconds: usesTime(entry.measurementModeSnapshot) ? Number(form.durationSeconds) : undefined,
      loadAdjustmentKg: usesLoad(entry.measurementModeSnapshot) && rawLoad !== '' ? toKilograms(Number(rawLoad), unit) : undefined,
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
        load: nextTarget.loadAdjustmentKg === undefined ? '' : fromKilograms(nextTarget.loadAdjustmentKg, unit).toString(),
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
      const draft = buildSetDraft(editingSetForm, entry, existing.order)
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
      setTemplates((current) => [...current.filter((item) => item.id !== template.id), template].sort((a, b) => a.name.localeCompare(b.name)))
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
      await repository.deleteSet(set.id)
      const remaining = (setsByExercise[entry.id] ?? []).filter((item) => item.id !== set.id)
      const reordered = remaining.map((item, index) => ({ ...item, order: index }))
      for (const item of reordered) await repository.updateSet(item)
      setSetsByExercise((current) => ({ ...current, [entry.id]: reordered }))
    } catch {
      setError('Could not remove this set.')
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
    } catch {
      setError('Could not remove this exercise from the workout.')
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
    } catch {
      setError('Could not reorder exercises.')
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
    return (
      <section className="workout-view" aria-labelledby="workout-title">
        <button className="back-link" type="button" onClick={onExit}>← Home</button>
        <p className="eyebrow">A FRESH PAGE</p>
        <h1 id="workout-title">Start a workout<span>.</span></h1>
        <p className="catalog-intro">Your session is saved as you go, so you can leave and come back anytime.</p>
        {exerciseOptions.length === 0 && <p className="catalog-error">Add at least one exercise in your library before starting.</p>}
        {templates.length > 0 && <label className="form-label">Start from a saved template <span className="optional-label">Optional</span>
          <select value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)} aria-label="Choose workout template">
            <option value="">Start with an empty workout</option>
            {templates.map((template) => <option value={template.id} key={template.id}>{template.name} · {template.exercises.length} exercises</option>)}
          </select>
        </label>}
        <form className="start-workout-form" onSubmit={(event) => void startWorkout(event)}>
          <label className="form-label">Workout name <span className="optional-label">Optional</span>
            <input maxLength={80} value={newWorkoutName} onChange={(event) => setNewWorkoutName(event.target.value)} placeholder="e.g. Monday strength" />
          </label>
          <button type="submit" className="save-button workout-start-submit" disabled={busy || exerciseOptions.length === 0}>{selectedTemplateId ? 'Start from template' : 'Start workout'}</button>
        </form>
        {templates.length > 0 && <ul className="template-manage-list" role="list" aria-label="Saved templates">
          {templates.map((template) => <li className="template-manage-row" key={template.id}>
            <span>{template.name}</span>
            <button type="button" aria-label={`Delete template ${template.name}`} onClick={() => {
              void confirm({ title: `Delete the “${template.name}” template?`, message: 'The template will be deleted. Workouts you have already logged are not affected.', confirmLabel: 'Delete template', destructive: true }).then((confirmed) => {
                if (!confirmed) return
                return repository.deleteTemplate(template.id)
                  .then(() => setTemplates((current) => current.filter((item) => item.id !== template.id)))
                  .catch(() => setError('Could not delete the workout template.'))
              })
            }}>Delete</button>
          </li>)}
        </ul>}
        {error && <p className="workout-message" role="status">{error}</p>}
        {dialog}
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
      <h1 id="workout-title">{finished ? (activeWorkout.name || 'Workout saved') : 'Let’s get to it'}<span>.</span></h1>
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
          <label className="form-label">Add an exercise
            <select value={selectedExerciseId} onChange={(event) => setSelectedExerciseId(event.target.value)} aria-label="Choose an exercise">
              {availableExerciseOptions.map((exercise) => <option value={exercise.id} key={exercise.id}>{exercise.name} · {exercise.category ?? 'Uncategorized'}</option>)}
            </select>
          </label>
          <button type="button" className="secondary-action" disabled={!selectedExercise || !availableExerciseOptions.some((exercise) => exercise.id === selectedExercise.id) || busy} onClick={() => void addExercise()}>{availableExerciseOptions.length === 0 ? 'All exercises added' : 'Add exercise section'}</button>
        </div>
      )}

      {workoutExercises.length === 0 ? (
        <div className="catalog-empty-state"><span className="empty-glyph" aria-hidden="true">＋</span><h2>No exercises yet</h2><p>Add movements from your library to begin logging sets.</p></div>
      ) : (
        <div className="workout-exercise-list">
          {workoutExercises.map((entry, index) => {
            const mode = entry.measurementModeSnapshot
            const entrySets = setsByExercise[entry.id] ?? []
            const form = setForms[entry.id] ?? emptySet
            const bests = personalBests[entry.exerciseId] ?? {}
            return (
              <article className="workout-exercise-card" key={entry.id}>
                <div className="workout-exercise-heading">
                  <div className="exercise-monogram" aria-hidden="true">{index + 1}</div>
                  <div className="exercise-card-copy"><h2>{entry.exerciseNameSnapshot}</h2><p>{mode.replace('-', ' + ')}{unit ? ` · ${unit}` : ''}</p>
                    {(bests.maxReps !== undefined || bests.longestDurationSeconds !== undefined || bests.greatestLoadAdjustmentKg !== undefined) && <p className="personal-best-summary">Logged bests: {[bests.maxReps !== undefined ? `${bests.maxReps} reps` : '', bests.longestDurationSeconds !== undefined ? formatTimer(bests.longestDurationSeconds) : '', bests.greatestLoadAdjustmentKg !== undefined ? formatLoad(bests.greatestLoadAdjustmentKg, unit) : ''].filter(Boolean).join(' · ')}</p>}
                    {(bests.completedSetCount ?? 0) > 0 && <p className="personal-best-summary">History: {bests.completedSetCount} sets{bests.totalReps !== undefined ? ` · ${bests.totalReps} total reps` : ''}{bests.totalDurationSeconds !== undefined ? ` · ${formatTimer(bests.totalDurationSeconds)} total time` : ''}</p>}
                  </div>
                  {!finished && <div className="reorder-actions" role="group" aria-label={`Reorder ${entry.exerciseNameSnapshot}`}>
                    <button type="button" aria-label={`Move ${entry.exerciseNameSnapshot} up`} disabled={index === 0} onClick={() => void moveExercise(entry, -1)}>↑</button>
                    <button type="button" aria-label={`Move ${entry.exerciseNameSnapshot} down`} disabled={index === workoutExercises.length - 1} onClick={() => void moveExercise(entry, 1)}>↓</button>
                    <button type="button" aria-label={`Remove ${entry.exerciseNameSnapshot}`} onClick={() => void removeExercise(entry)}>×</button>
                  </div>}
                </div>

                {entry.targetSets && entry.targetSets.length > 0 && <p className="template-target-summary">Template targets: {entry.targetSets.length} sets · {entry.targetSets.map((target, targetIndex) => `${target.reps !== undefined ? `${target.reps} reps` : target.durationSeconds !== undefined ? formatTimer(target.durationSeconds) : 'Set'}${target.restSecondsAfter !== undefined && target.restSecondsAfter > 0 ? ` · rest ${formatTimer(target.restSecondsAfter)}` : targetIndex === entry.targetSets!.length - 1 ? '' : ''}`).join(' / ')}</p>}

                {entrySets.length > 0 && <ol className="logged-set-list" aria-label={`Sets for ${entry.exerciseNameSnapshot}`}>
                  {entrySets.map((set) => (
                    <li key={set.id} className="logged-set-row">
                      {editingSetId === set.id ? (
                        <fieldset className="edit-set-fields">
                          <legend className="sr-only">{`Edit set ${set.order + 1} of ${entry.exerciseNameSnapshot}`}</legend>
                          {usesReps(mode) && <label>Reps<input type="number" min="1" step="1" value={editingSetForm.reps} onChange={(event) => setEditingSetForm({ ...editingSetForm, reps: event.target.value })} /></label>}
                          {usesTime(mode) && <label>Seconds<input type="number" min="1" step="1" value={editingSetForm.durationSeconds} onChange={(event) => setEditingSetForm({ ...editingSetForm, durationSeconds: event.target.value })} /></label>}
                          {usesLoad(mode) && <label>Load ({unit})<input type="number" step="any" value={editingSetForm.load} onChange={(event) => setEditingSetForm({ ...editingSetForm, load: event.target.value })} /></label>}
                          <label>Rest after (sec)<input type="number" min="0" step="1" value={editingSetForm.restAfterSeconds} onChange={(event) => setEditingSetForm({ ...editingSetForm, restAfterSeconds: event.target.value })} placeholder="Default" /></label>
                          <button type="button" onClick={() => void updateSet(entry, set)}>Save</button>
                          <button type="button" onClick={() => setEditingSetId(undefined)}>Cancel</button>
                        </fieldset>
                      ) : <>
                        <span className="set-number">{set.order + 1}</span>
                        {set.reps !== undefined && <strong>{set.reps}<small> reps</small></strong>}
                        {set.durationSeconds !== undefined && <strong>{set.durationSeconds}<small> sec</small></strong>}
                        {set.loadAdjustmentKg !== undefined && <strong>{formatLoad(set.loadAdjustmentKg, unit)}</strong>}
                        {newBestSetIds.includes(set.id) && <span className="new-best-badge">New best</span>}
                        {set.restSecondsAfter !== undefined && set.restSecondsAfter > 0 && <small className="rest-override-note">Rest {formatTimer(set.restSecondsAfter)}</small>}
                        {set.notes && <span className="set-notes">{set.notes}</span>}
                        {!finished && <span className="set-actions"><button type="button" aria-label={`Edit set ${set.order + 1}`} onClick={() => { setEditingSetId(set.id); setEditingSetForm(toSetForm(set, unit)) }}>Edit</button><button type="button" aria-label={`Delete set ${set.order + 1}`} onClick={() => void deleteSet(entry, set)}>×</button></span>}
                      </>}
                    </li>
                  ))}
                </ol>}

                {!finished && recentSets[entry.exerciseId] && <button className="recent-prefill-button" type="button" onClick={() => prefillFromRecent(entry)}>Use last set values</button>}
                {!finished && <fieldset className="set-entry-form">
                  <legend className="sr-only">{`${entry.exerciseNameSnapshot} — new set`}</legend>
                  {usesReps(mode) && <label>Reps<input inputMode="numeric" type="number" min="1" step="1" value={form.reps} onChange={(event) => setSetForms((current) => ({ ...current, [entry.id]: { ...form, reps: event.target.value } }))} placeholder="0" /></label>}
                  {usesTime(mode) && <div className="stopwatch-control"><label>Duration (sec)<input inputMode="numeric" type="number" min="1" step="1" value={stopwatchStartedAt[entry.id] === undefined ? form.durationSeconds : Math.floor((clockNow - stopwatchStartedAt[entry.id]) / 1000).toString()} onChange={(event) => setSetForms((current) => ({ ...current, [entry.id]: { ...form, durationSeconds: event.target.value } }))} placeholder="0" /></label><button type="button" className="timer-button" onClick={() => stopwatchStartedAt[entry.id] === undefined ? startStopwatch(entry, form.durationSeconds) : stopStopwatch(entry)}>{stopwatchStartedAt[entry.id] === undefined ? 'Start stopwatch' : 'Stop & use time'}</button></div>}
                  {usesLoad(mode) && <label>Load ({unit})<input inputMode="decimal" type="number" step="any" value={form.load} onChange={(event) => setSetForms((current) => ({ ...current, [entry.id]: { ...form, load: event.target.value } }))} placeholder="+ / −" /></label>}
                  <label>Rest after (sec)<input inputMode="numeric" type="number" min="0" step="1" value={form.restAfterSeconds} onChange={(event) => setSetForms((current) => ({ ...current, [entry.id]: { ...form, restAfterSeconds: event.target.value } }))} placeholder={`${entry.defaultRestSeconds ?? defaultRestSeconds} default`} /></label>
                  <label className="set-notes-input">Notes<input value={form.notes} onChange={(event) => setSetForms((current) => ({ ...current, [entry.id]: { ...form, notes: event.target.value } }))} placeholder="Optional" /></label>
                  <button type="button" disabled={busy} onClick={() => void saveSet(entry)}>Add set {entrySets.length + 1}</button>
                </fieldset>}
                {entrySets.length === 0 && !finished && <p className="recent-set-hint">Your first set will appear here. Entries are saved on this device.</p>}
              </article>
            )
          })}
        </div>
      )}

      {error && <p className="workout-message" role="status">{error}</p>}
      {!finished && <button type="button" className="finish-workout-button" onClick={() => void finishWorkout()}>Finish workout</button>}
      {dialog}
    </section>
  )
}
