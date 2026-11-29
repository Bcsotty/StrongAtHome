import 'fake-indexeddb/auto'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Exercise, Workout } from '../domain/types'
import { closeWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'
import { SetRepository } from './setRepository'

const timestamp = '2026-10-26T12:00:00.000Z'
const workout: Workout = { id: 'workout', startedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }
const exercise: Exercise = {
  id: 'press', name: 'Press', measurementMode: 'reps-load', archived: false, createdAt: timestamp, updatedAt: timestamp,
}
let databaseName: string
let repository: WorkoutRepository

beforeEach(() => {
  databaseName = `set-repository-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
})

afterEach(async () => {
  cleanup()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

async function addExercise(workoutId = workout.id, exerciseId = exercise.id) {
  return repository.addExerciseToWorkout({ workoutId, exerciseId, order: 0 })
}

it('shares persisted sets between the standalone set repository and the workout facade', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const sets = new SetRepository(databaseName)

  const logged = await sets.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
  expect(await repository.listSets(entry.id)).toEqual([logged])
  await repository.updateSet({ ...logged, completedAt: undefined })
  expect((await sets.listSets(entry.id))[0].completedAt).toBeUndefined()
})
