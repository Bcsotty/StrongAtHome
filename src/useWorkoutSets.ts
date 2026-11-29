import { useCallback, useEffect, useRef, useState } from 'react'
import { formatClock } from './domain/clock'
import { computeActiveRest } from './domain/restTimer'
import type { ExercisePersonalBests, LoadUnit, SetEntry, Workout, WorkoutExercise } from './domain/types'
import type { ExerciseSetCardProps, ExerciseSetCardRow } from './ExerciseSetCard'
import { keepKeys, useLive, without, type ById } from './liveState'
import { usesTime } from './measurement'
import type { WorkoutRepository } from './storage/repository'
import { clearStopwatch, readRestDeadline, readStopwatch, writeStopwatch } from './workoutTimerStorage'
import {
  flipLoadSign, formatPrevious, mergeBests, newBestLabels, parseRowDraft, requiredMissing, toRowDraft, valuesOf,
  type RowDraft, type RowValues,
} from './workoutSetRows'

export interface UseWorkoutSetsArgs {
  repository: WorkoutRepository
  workout: Workout | undefined
  /** Ordered; owned by the container (add, remove and reorder happen there). */
  entries: WorkoutExercise[]
  unit: LoadUnit
  defaultRestSeconds: number
  /** Epoch ms; the container ticks this while a workout is active. */
  now: number
}

export type SetCardHandlers = Pick<ExerciseSetCardProps,
  'onAddSet' | 'onToggleStopwatch' | 'onChange' | 'onCommit' | 'onToggleComplete' | 'onDelete' | 'onToggleRest' | 'onToggleLoadSign' | 'onRestChange' | 'onRestDelete'>

export interface WorkoutSets {
  loading: boolean
  /** The last polite status message ("Set 2 deleted", "Logged best: Most reps.", errors). */
  status: string
  rowsFor(entryId: string): ExerciseSetCardRow[]
  stopwatchFor(entryId: string): { running: boolean; elapsedSeconds: number }
  hasRunningStopwatch: boolean
  handlersFor(entry: WorkoutExercise): SetCardHandlers
  reloadEntry(entryId: string): Promise<void>
}

const messageOf = (reason: unknown, fallback: string) => reason instanceof Error && reason.message ? reason.message : fallback

const sameValues = (a: SetEntry, b: SetEntry, mode: WorkoutExercise['measurementModeSnapshot']) => {
  const x = valuesOf(a, mode)
  const y = valuesOf(b, mode)
  return x.reps === y.reps && x.durationSeconds === y.durationSeconds && x.loadAdjustmentKg === y.loadAdjustmentKg
}

/**
 * State and actions for the compact set rows of the active workout: stored sets, text drafts, row errors,
 * previous-session values, personal bests and stopwatches. Writes run one at a time (blur-commit and the
 * complete toggle fire back to back), and results from an earlier workout or after unmount are ignored.
 */
export function useWorkoutSets({ repository, workout, entries, unit, defaultRestSeconds, now }: UseWorkoutSetsArgs): WorkoutSets {
  const workoutId = workout?.id
  const [sets, setsRef, updateSets] = useLive<ById<SetEntry[]>>({})
  const [drafts, draftsRef, updateDrafts] = useLive<ById<RowDraft>>({})
  const [errors, , updateErrors] = useLive<ById<string>>({})
  const [previous, previousRef, updatePrevious] = useLive<ById<SetEntry[]>>({})
  const [, bestsRef, updateBests] = useLive<ById<ExercisePersonalBests>>({})
  const [stopwatches, stopwatchesRef, updateStopwatches] = useLive<ById<number>>({})
  const [status, setStatus] = useState('')
  const generation = useRef(0)
  const inflight = useRef(new Set<string>())
  const queue = useRef<Promise<void>>(Promise.resolve())
  const unitRef = useRef(unit)

  const stale = (gen: number) => gen !== generation.current
  const seedDrafts = (list: SetEntry[]) => updateDrafts((c) => ({ ...c, ...Object.fromEntries(list.map((set) => [set.id, toRowDraft(set, unitRef.current)])) }))
  const setRowError = (setId: string, message?: string) => updateErrors((c) => message === undefined ? without(c, setId) : { ...c, [setId]: message })
  const findSet = (entryId: string, setId: string) => setsRef.current[entryId]?.find((set) => set.id === setId)
  const replaceSet = (entryId: string, saved: SetEntry) =>
    updateSets((c) => ({ ...c, [entryId]: (c[entryId] ?? []).map((set) => set.id === saved.id ? saved : set) }))
  const restOf = (set: SetEntry, entry: WorkoutExercise) => set.restSecondsAfter ?? entry.defaultRestSeconds ?? defaultRestSeconds

  const enqueue = useCallback((task: (gen: number) => Promise<unknown>) => {
    const gen = generation.current
    const run = queue.current.then(async () => {
      if (gen !== generation.current) return
      try { await task(gen) } catch (reason) {
        if (gen === generation.current) setStatus(messageOf(reason, 'Something went wrong. Please try again.'))
      }
    })
    queue.current = run
    return run
  }, [])

  // A new workout (or unmount) invalidates everything in flight.
  useEffect(() => {
    generation.current++
    inflight.current.clear()
    for (const update of [updateSets, updateDrafts, updateErrors, updatePrevious, updateBests, updateStopwatches]) update(() => ({}))
    setStatus('')
    return () => { generation.current++ }
  }, [workoutId, updateSets, updateDrafts, updateErrors, updatePrevious, updateBests, updateStopwatches])

  useEffect(() => {
    unitRef.current = unit
    updateDrafts(() => Object.fromEntries(Object.values(setsRef.current).flat().map((set) => [set.id, toRowDraft(set, unit)])))
  }, [unit, setsRef, updateDrafts])

  // Load the sets of every entry that is not loaded yet (including entries added later) and drop removed ones.
  const entryKey = entries.map((entry) => `${entry.id}:${entry.exerciseId}`).join('|')
  useEffect(() => {
    if (!workoutId) return
    const gen = generation.current
    const live = new Set(entries.map((entry) => entry.id))
    updateSets((c) => keepKeys(c, (id) => live.has(id)))
    updateStopwatches((c) => keepKeys(c, (id) => live.has(id)))
    const liveSetIds = new Set(Object.values(setsRef.current).flat().map((set) => set.id))
    updateDrafts((c) => keepKeys(c, (id) => liveSetIds.has(id)))
    updateErrors((c) => keepKeys(c, (id) => liveSetIds.has(id)))

    const missing = entries.filter((entry) => !(entry.id in setsRef.current) && !inflight.current.has(entry.id))
    if (missing.length === 0) return
    for (const entry of missing) inflight.current.add(entry.id)
    const exerciseIds = [...new Set(missing.map((entry) => entry.exerciseId))].filter((id) => !(id in previousRef.current))
    void (async () => {
      try {
        // Previous values and bests are enrichment: failing to load them must not block logging.
        const noPrevious: ById<SetEntry[]> = {}
        const [lists, previousSets, bestList] = await Promise.all([
          Promise.all(missing.map((entry) => repository.listSets(entry.id))),
          exerciseIds.length ? repository.listPreviousSetsForExercises(exerciseIds, { excludeWorkoutId: workoutId }).catch(() => noPrevious) : noPrevious,
          Promise.all(exerciseIds.map((id) => repository.getExercisePersonalBests(id).catch((): ExercisePersonalBests => ({})))),
        ])
        if (stale(gen)) return
        updatePrevious((c) => ({ ...c, ...Object.fromEntries(exerciseIds.map((id) => [id, previousSets[id] ?? []])) }))
        updateBests((c) => ({ ...c, ...Object.fromEntries(exerciseIds.map((id, index) => [id, bestList[index]])) }))
        updateSets((c) => ({ ...c, ...Object.fromEntries(missing.map((entry, index) => [entry.id, lists[index]])) }))
        seedDrafts(lists.flat())
        const restored = missing.flatMap((entry) => {
          const startedAt = usesTime(entry.measurementModeSnapshot) ? readStopwatch(entry.id) : undefined
          return startedAt === undefined ? [] : [[entry.id, startedAt] as const]
        })
        if (restored.length) updateStopwatches((c) => ({ ...c, ...Object.fromEntries(restored) }))
      } catch (reason) {
        if (stale(gen)) return
        updateSets((c) => ({ ...c, ...Object.fromEntries(missing.map((entry) => [entry.id, c[entry.id] ?? []])) }))
        setStatus(messageOf(reason, 'Could not load your sets. Please try again.'))
      } finally {
        if (!stale(gen)) for (const entry of missing) inflight.current.delete(entry.id)
      }
    })()
    // Keyed on the entry ids and exercises rather than array identity, which the container may rebuild every render.
  }, [workoutId, entryKey, repository])

  /** Writes `next` and, on success, adopts it; failures become the row's error. */
  async function persist(entry: WorkoutExercise, next: SetEntry, gen: number): Promise<boolean> {
    try { await repository.updateSet(next) } catch (reason) {
      if (!stale(gen)) setRowError(next.id, messageOf(reason, 'Could not save this set.'))
      return false
    }
    if (stale(gen)) return false
    replaceSet(entry.id, next)
    setRowError(next.id)
    return true
  }

  /** Blur: validate the draft and save it when it differs from the stored set. */
  async function commit(entry: WorkoutExercise, setId: string, gen: number): Promise<boolean> {
    const stored = findSet(entry.id, setId)
    const draft = draftsRef.current[setId]
    if (!stored || !draft) return false
    const mode = entry.measurementModeSnapshot
    const parsed = parseRowDraft(draft, stored, mode, unitRef.current)
    if (!parsed.ok) { setRowError(setId, parsed.error); return false }
    const missing = stored.completedAt !== undefined ? requiredMissing(parsed.values, mode) : undefined
    if (missing) { setRowError(setId, missing); return false }
    const next: SetEntry = { ...stored, ...parsed.values }
    updateDrafts((c) => ({ ...c, [setId]: toRowDraft(next, unitRef.current) }))
    if (sameValues(stored, next, mode)) { setRowError(setId); return true }
    return persist(entry, next, gen)
  }

  async function toggleComplete(entry: WorkoutExercise, setId: string, gen: number) {
    const stored = findSet(entry.id, setId)
    if (!stored) return
    const mode = entry.measurementModeSnapshot
    let values: RowValues | undefined
    if (stored.completedAt === undefined) {
      const parsed = parseRowDraft(draftsRef.current[setId] ?? toRowDraft(stored, unitRef.current), stored, mode, unitRef.current)
      if (!parsed.ok) { setRowError(setId, parsed.error); return }
      const missing = requiredMissing(parsed.values, mode)
      if (missing) { setRowError(setId, missing); return }
      values = parsed.values
    }
    let saved: SetEntry
    try { saved = await repository.setSetCompletion(setId, values !== undefined, values) } catch (reason) {
      if (!stale(gen)) setRowError(setId, messageOf(reason, 'Could not update this set.'))
      return
    }
    if (stale(gen)) return
    replaceSet(entry.id, saved)
    seedDrafts([saved])
    setRowError(setId)
    if (values === undefined) return
    const labels = newBestLabels(saved, bestsRef.current[entry.exerciseId])
    updateBests((c) => ({ ...c, [entry.exerciseId]: mergeBests(c[entry.exerciseId], saved) }))
    setStatus(labels.length ? `Logged best: ${labels.join(', ')}.` : `Set ${saved.order + 1} complete`)
  }

  async function addSet(entry: WorkoutExercise, gen: number) {
    const list = setsRef.current[entry.id] ?? []
    const mode = entry.measurementModeSnapshot
    const prior = previousRef.current[entry.exerciseId]?.[list.length]
    const last = list.at(-1)
    let values: RowValues = {}
    if (prior) values = valuesOf(prior, mode)
    else if (last) {
      const parsed = parseRowDraft(draftsRef.current[last.id] ?? toRowDraft(last, unitRef.current), last, mode, unitRef.current)
      values = parsed.ok ? parsed.values : valuesOf(last, mode)
    }
    const created = await repository.addPlannedSet(entry.id, values)
    if (stale(gen)) return
    updateSets((c) => ({ ...c, [entry.id]: [...(c[entry.id] ?? []), created] }))
    seedDrafts([created])
  }

  async function deleteSet(entry: WorkoutExercise, setId: string, gen: number) {
    const stored = findSet(entry.id, setId)
    if (!stored) return
    const remaining = await repository.deleteSetAndRenumber(setId)
    if (stale(gen)) return
    updateSets((c) => ({ ...c, [entry.id]: remaining }))
    updateDrafts((c) => without(c, setId))
    setRowError(setId)
    setStatus(`Set ${stored.order + 1} deleted`)
  }

  async function setRest(entry: WorkoutExercise, setId: string, gen: number, seconds?: number) {
    const stored = findSet(entry.id, setId)
    if (!stored) return
    const next = seconds ?? (restOf(stored, entry) > 0 ? 0 : entry.defaultRestSeconds ?? defaultRestSeconds)
    await persist(entry, { ...stored, restSecondsAfter: next }, gen)
  }

  async function toggleLoadSign(entry: WorkoutExercise, setId: string, gen: number) {
    const draft = draftsRef.current[setId]
    if (!draft) return
    updateDrafts((c) => ({ ...c, [setId]: { ...draft, load: flipLoadSign(draft.load) } }))
    await commit(entry, setId, gen)
  }

  /** Start, or stop and write the elapsed time into the first incomplete row (without completing it). */
  function toggleStopwatch(entry: WorkoutExercise) {
    if (!usesTime(entry.measurementModeSnapshot)) return
    const startedAt = stopwatchesRef.current[entry.id]
    if (startedAt === undefined) {
      const started = Date.now()
      updateStopwatches((c) => ({ ...c, [entry.id]: started }))
      writeStopwatch(entry.id, started)
      return
    }
    const elapsed = Math.max(1, Math.floor((Date.now() - startedAt) / 1000))
    updateStopwatches((c) => without(c, entry.id))
    clearStopwatch(entry.id)
    const target = (setsRef.current[entry.id] ?? []).find((set) => set.completedAt === undefined)
    if (!target) { setStatus(`Stopwatch stopped at ${formatClock(elapsed)}. Add a set to record it.`); return }
    updateDrafts((c) => ({ ...c, [target.id]: { ...(c[target.id] ?? toRowDraft(target, unitRef.current)), durationSeconds: formatClock(elapsed) } }))
    void enqueue((gen) => commit(entry, target.id, gen))
  }

  /** Re-reads one entry's rows (e.g. after the container changed its sets), replacing drafts and errors. */
  const reloadEntry = useCallback((entryId: string) => enqueue(async (gen) => {
    const list = await repository.listSets(entryId)
    if (stale(gen)) return
    const dropped = new Set((setsRef.current[entryId] ?? []).map((set) => set.id))
    updateSets((c) => ({ ...c, [entryId]: list }))
    updateErrors((c) => keepKeys(c, (id) => !dropped.has(id)))
    updateDrafts((c) => keepKeys(c, (id) => !dropped.has(id)))
    seedDrafts(list)
  }), [repository, enqueue])

  const activeRest = (() => {
    try {
      return computeActiveRest({ entries, sets: Object.values(sets).flat(), now, storedDeadline: readRestDeadline })
    } catch { return undefined }
  })()

  return {
    loading: Boolean(workout) && entries.some((entry) => !(entry.id in sets)),
    status,
    hasRunningStopwatch: Object.keys(stopwatches).length > 0,
    rowsFor(entryId) {
      const entry = entries.find((candidate) => candidate.id === entryId)
      if (!entry) return []
      return (sets[entryId] ?? []).map((set, index) => {
        const restSeconds = restOf(set, entry)
        return {
          id: set.id,
          number: set.order + 1,
          previous: formatPrevious(previous[entry.exerciseId]?.[index], entry.measurementModeSnapshot, unit),
          ...(drafts[set.id] ?? toRowDraft(set, unit)),
          completed: set.completedAt !== undefined,
          error: errors[set.id],
          hasRest: restSeconds > 0,
          restSeconds,
          restRemainingSeconds: activeRest?.setId === set.id ? Math.ceil((activeRest.endsAt - now) / 1000) : undefined,
        }
      })
    },
    stopwatchFor(entryId) {
      const startedAt = stopwatches[entryId]
      return startedAt === undefined ? { running: false, elapsedSeconds: 0 } : { running: true, elapsedSeconds: Math.max(0, Math.floor((now - startedAt) / 1000)) }
    },
    handlersFor(entry) {
      return {
        onAddSet: () => { void enqueue((gen) => addSet(entry, gen)) },
        onToggleStopwatch: () => toggleStopwatch(entry),
        onChange: (id, patch) => {
          updateDrafts((c) => c[id] ? { ...c, [id]: { ...c[id], ...patch } } : c)
          setRowError(id)
        },
        onCommit: (id) => { void enqueue((gen) => commit(entry, id, gen)) },
        onToggleComplete: (id) => { void enqueue((gen) => toggleComplete(entry, id, gen)) },
        onDelete: (id) => { void enqueue((gen) => deleteSet(entry, id, gen)) },
        onToggleRest: (id) => { void enqueue((gen) => setRest(entry, id, gen)) },
        onToggleLoadSign: (id) => { void enqueue((gen) => toggleLoadSign(entry, id, gen)) },
        onRestChange: (id, seconds) => { void enqueue((gen) => setRest(entry, id, gen, seconds)) },
        onRestDelete: (id) => { void enqueue((gen) => setRest(entry, id, gen, 0)) },
      }
    },
    reloadEntry,
  }
}
