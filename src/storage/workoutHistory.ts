import type { IDBPDatabase, IDBPTransaction, StoreNames } from 'idb'
import type { SetEntry, Workout, WorkoutExercise } from '../domain/types'
import type { openWorkoutDatabase } from './database'

export const historyStores = ['workouts', 'workoutExercises', 'sets'] as const
export const compareOrder = (a: { order: number }, b: { order: number }) => a.order - b.order

type DatabaseSchema = Awaited<ReturnType<typeof openWorkoutDatabase>> extends IDBPDatabase<infer Schema> ? Schema : never
export type HistoryStores = ArrayLike<StoreNames<DatabaseSchema>>
export type HistoryTransaction<Stores extends HistoryStores> = IDBPTransaction<DatabaseSchema, Stores, 'readonly' | 'readwrite'>
export type PreviousSetOptions = { excludeWorkoutId?: string }

function completionSortTime(workout: Workout): number {
  const completed = Date.parse(workout.completedAt ?? '')
  return Number.isFinite(completed) ? completed : Date.parse(workout.startedAt)
}

export function newestCompletionFirst(a: Workout, b: Workout): number {
  return (completionSortTime(b) - completionSortTime(a)) || (Date.parse(b.startedAt) - Date.parse(a.startedAt))
}

/** Shares the caller's transaction for reads and for atomic planned-row seeding. */
export async function readPreviousSets<Stores extends HistoryStores>(
  tx: HistoryTransaction<Stores>, exerciseIds: string[], options?: PreviousSetOptions,
): Promise<Record<string, SetEntry[]>> {
  const exercises = tx.objectStore('workoutExercises').index('by-exercise')
  const sets = tx.objectStore('sets').index('by-workout-exercise')
  const workouts = tx.objectStore('workouts')
  const workoutReads = new Map<string, Promise<Workout | undefined>>()

  async function latestSets(exerciseId: string): Promise<SetEntry[]> {
    const byWorkout = new Map<string, WorkoutExercise[]>()
    for (const entry of await exercises.getAll(exerciseId)) {
      if (entry.workoutId === options?.excludeWorkoutId) continue
      const siblings = byWorkout.get(entry.workoutId)
      if (siblings) siblings.push(entry)
      else byWorkout.set(entry.workoutId, [entry])
    }
    const candidates = await Promise.all(Array.from(byWorkout.keys(), (id) => {
      const read = workoutReads.get(id) ?? workouts.get(id)
      workoutReads.set(id, read)
      return read
    }))
    const completedWorkouts = candidates.filter((workout) => workout !== undefined)
      .filter((workout) => workout.completedAt !== undefined).sort(newestCompletionFirst)
    for (const workout of completedWorkouts) {
      const entries = byWorkout.get(workout.id) ?? []
      const completed = (await Promise.all(entries.map(({ id }) => sets.getAll(id))))
        .flat().filter((set) => set.completedAt !== undefined)
      if (completed.length) return completed.sort(compareOrder)
    }
    return []
  }

  return Object.fromEntries(await Promise.all(Array.from(new Set(exerciseIds), async (id) => [id, await latestSets(id)] as const)))
}
