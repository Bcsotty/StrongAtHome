import { MAX_SETS_PER_WORKOUT, MAX_SETS_PER_WORKOUT_EXERCISE } from '../domain/validation'
import type { HistoryStores, HistoryTransaction } from './workoutHistory'

export function assertWorkoutSetLimits(exerciseCount: number, workoutCount: number): void {
  if (exerciseCount > MAX_SETS_PER_WORKOUT_EXERCISE) {
    throw new Error(`An exercise can have at most ${MAX_SETS_PER_WORKOUT_EXERCISE} sets.`)
  }
  if (workoutCount > MAX_SETS_PER_WORKOUT) {
    throw new Error(`A workout can have at most ${MAX_SETS_PER_WORKOUT} sets.`)
  }
}

export async function countWorkoutSets<Stores extends HistoryStores>(
  tx: HistoryTransaction<Stores>, workoutId: string, exerciseIds?: string[],
): Promise<number> {
  const ids = exerciseIds ?? await tx.objectStore('workoutExercises').index('by-workout').getAllKeys(workoutId)
  const index = tx.objectStore('sets').index('by-workout-exercise')
  const counts = await Promise.all(ids.map((id) => index.count(id)))
  return counts.reduce((total, count) => total + count, 0)
}
