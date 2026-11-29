import { useCallback, useEffect, useState } from 'react'
import type { Exercise, LoadUnit, Workout, WorkoutExercise } from './domain/types'
import { useLive } from './liveState'
import type { WorkoutRepository } from './storage/repository'
import { clearStopwatch } from './workoutTimerStorage'

export const messageOf = (reason: unknown, fallback: string) => reason instanceof Error && reason.message ? reason.message : fallback

/**
 * The active workout and its exercise list: loading (starter exercises are seeded first, because the picker reads
 * the catalog), adding from the picker with planned rows, removing, and reordering. Sets themselves belong to
 * `useWorkoutSets`. Actions resolve to a polite status message (or undefined when there is nothing to say).
 */
export function useActiveWorkout(repository: WorkoutRepository) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [workout, setWorkout] = useState<Workout>()
  const [entries, entriesRef, updateEntries] = useLive<WorkoutExercise[]>([])
  const [unit, setUnit] = useState<LoadUnit>('kg')
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(90)
  // Exercises whose repository writes are still pending; the picker lists them as "Added" so a slow add never blocks the UI.
  const [addingExerciseIds, setAddingExerciseIds] = useState<string[]>([])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await repository.ensureStarterExercises()
        const [found, preferences] = await Promise.all([repository.getActiveWorkout(), repository.getPreferences()])
        const list = found ? await repository.listWorkoutExercises(found.id) : []
        if (!active) return
        setUnit(preferences.loadUnit)
        setDefaultRestSeconds(preferences.defaultRestSeconds ?? 90)
        updateEntries(() => list)
        setWorkout(found)
      } catch {
        if (active) setLoadError('Could not load workout data. Please try again.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [repository, updateEntries])

  /** Re-reads the exercise list (finishing removes exercises that have no completed sets). */
  const refreshEntries = useCallback(async (): Promise<WorkoutExercise[]> => {
    if (!workout) return []
    const list = await repository.listWorkoutExercises(workout.id)
    updateEntries(() => list)
    return list
  }, [repository, workout, updateEntries])

  const addExercises = useCallback(async (selected: Exercise[]): Promise<string | undefined> => {
    if (!workout || selected.length === 0) return undefined
    const ids = selected.map((exercise) => exercise.id)
    setAddingExerciseIds((current) => [...current, ...ids])
    const added: WorkoutExercise[] = []
    let failed = false
    try {
      for (const exercise of selected) {
        added.push(await repository.addExerciseToWorkout({
          workoutId: workout.id,
          exerciseId: exercise.id,
          order: entriesRef.current.length + added.length,
          seedPlannedSets: true,
        }))
      }
    } catch {
      failed = true
    } finally {
      if (added.length > 0) updateEntries((current) => [...current, ...added])
      setAddingExerciseIds((current) => current.filter((id) => !ids.includes(id)))
    }
    if (!failed) return added.length === 1 ? 'Exercise added.' : `${added.length} exercises added.`
    if (added.length === 0) return 'Could not add that exercise. Please try again.'
    return `Added ${added.length} of ${selected.length} exercises. ${selected[added.length].name} could not be added. Please try again.`
  }, [repository, workout, entriesRef, updateEntries])

  const removeEntry = useCallback(async (entry: WorkoutExercise): Promise<string | undefined> => {
    if (!workout) return undefined
    try {
      await repository.removeWorkoutExercise(entry.id)
      clearStopwatch(entry.id)
      const remaining = entriesRef.current.filter((item) => item.id !== entry.id)
      const renumbered = await repository.reorderWorkoutExercises(workout.id, remaining.map((item) => item.id))
      updateEntries(() => renumbered)
      return `${entry.exerciseNameSnapshot} removed.`
    } catch (reason) {
      return messageOf(reason, 'Could not remove this exercise from the workout.')
    }
  }, [repository, workout, entriesRef, updateEntries])

  const moveEntry = useCallback(async (entry: WorkoutExercise, direction: -1 | 1): Promise<string | undefined> => {
    if (!workout) return undefined
    const reordered = [...entriesRef.current]
    const from = reordered.findIndex((item) => item.id === entry.id)
    const to = from + direction
    if (from < 0 || to < 0 || to >= reordered.length) return undefined
    ;[reordered[from], reordered[to]] = [reordered[to], reordered[from]]
    try {
      const next = await repository.reorderWorkoutExercises(workout.id, reordered.map((item) => item.id))
      updateEntries(() => next)
      return undefined
    } catch (reason) {
      return messageOf(reason, 'Could not reorder exercises.')
    }
  }, [repository, workout, entriesRef, updateEntries])

  return {
    loading, loadError, workout, setWorkout, entries, unit, defaultRestSeconds, setDefaultRestSeconds,
    addingExerciseIds, refreshEntries, addExercises, removeEntry, moveEntry,
  }
}
