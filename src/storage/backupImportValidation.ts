import type { SetEntry, Workout, WorkoutExercise } from '../domain/types'
import { assertValid, validateSetEntry } from '../domain/validation'
import { assertWorkoutSetLimits } from './workoutSetLimits'

export function validateImportedWorkoutRows(
  workouts: ReadonlyMap<string, Workout>, entries: ReadonlyMap<string, WorkoutExercise>, sets: Iterable<SetEntry>,
): void {
  let activeId: string | undefined
  for (const workout of workouts.values()) {
    if (workout.completedAt !== undefined) continue
    if (activeId !== undefined) throw new Error('Cannot import: only one in-progress workout is allowed.')
    activeId = workout.id
  }
  for (const entry of entries.values()) {
    if (!workouts.has(entry.workoutId)) throw new Error(`Workout "${entry.workoutId}" not found for entry "${entry.id}".`)
  }
  const countByEntry = new Map<string, number>()
  let activeSetCount = 0
  for (const set of sets) {
    const entry = entries.get(set.workoutExerciseId)
    if (!entry) throw new Error(`Workout exercise "${set.workoutExerciseId}" not found for set "${set.id}".`)
    if (entry.workoutId === activeId) {
      const count = (countByEntry.get(entry.id) ?? 0) + 1
      assertWorkoutSetLimits(count, ++activeSetCount)
      countByEntry.set(entry.id, count)
    } else if (set.completedAt === undefined) {
      throw new Error(`Set "${set.id}" in a completed workout must be marked complete.`)
    }
    assertValid(set, (record) => validateSetEntry(record, entry.measurementModeSnapshot))
  }
}
