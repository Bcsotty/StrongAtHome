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

async function saveSession(id: string, day: number, completionDay?: number) {
  const date = (day: number) => new Date(Date.UTC(2026, 9, day)).toISOString()
  await repository.saveWorkout({
    ...workout, id, startedAt: date(day), completedAt: completionDay === undefined ? undefined : date(completionDay),
  })
  return addExercise(id)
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

it('returns ordered, checked sets from the latest qualifying workout by completion time', async () => {
  await repository.saveExercise(exercise)
  const earlier = await saveSession('earlier-completion', 3, 4)
  const expected = await saveSession('latest-qualifying', 1, 5)
  const plannedOnly = await saveSession('planned-only', 5, 6)
  const active = await saveSession('active', 7)
  const log = (workoutExerciseId: string, order: number, reps: number) => repository.saveSet({ workoutExerciseId, order, reps })
  const fallback = await log(earlier.id, 0, 5)
  const last = await log(expected.id, 3, 8)
  const first = await log(expected.id, 0, 7)
  for (const entry of [expected, plannedOnly]) {
    const set = await log(entry.id, 1, 6)
    await repository.updateSet({ ...set, completedAt: undefined })
  }
  await log(active.id, 0, 10)

  expect(await repository.listPreviousSets(exercise.id, { excludeWorkoutId: active.workoutId })).toEqual([first, last])
  expect(await repository.listPreviousSets(exercise.id, { excludeWorkoutId: expected.workoutId })).toEqual([fallback])
  expect(await repository.listPreviousSets('never-used')).toEqual([])
})

it('looks up each requested exercise in the batch using the same history rules', async () => {
  const other = { ...exercise, id: '__proto__', name: 'Row' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(other)
  const old = await saveSession('old', 1, 5)
  const newer = await saveSession('newer', 2, 5)
  const otherEntry = await addExercise(old.workoutId, other.id)
  const entry = await repository.saveSet({ workoutExerciseId: newer.id, order: 0, reps: 9 })
  await repository.saveSet({ workoutExerciseId: old.id, order: 0, reps: 4 })
  const otherSet = await repository.saveSet({ workoutExerciseId: otherEntry.id, order: 0, reps: 6 })

  expect(await repository.listPreviousSetsForExercises([exercise.id, other.id, 'missing', exercise.id])).toEqual({
    [exercise.id]: [entry], [other.id]: [otherSet], missing: [],
  })
  expect(await repository.listPreviousSetsForExercises([other.id], { excludeWorkoutId: old.workoutId })).toEqual({ [other.id]: [] })
})
