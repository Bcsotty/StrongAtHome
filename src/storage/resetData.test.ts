import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exercise, Workout } from '../domain/types'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'
import { deleteAllData, removeAppLocalStorage } from './resetData'

const timestamp = '2026-10-26T12:00:00.000Z'
const databaseNames: string[] = []
let databaseName: string
let repository: WorkoutRepository

const exercise: Exercise = {
  id: 'custom-1', name: 'Custom curl', measurementMode: 'reps-load', archived: false, createdAt: timestamp, updatedAt: timestamp,
}
const workout: Workout = { id: 'workout-1', name: 'Active session', startedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }

beforeEach(() => {
  databaseName = `reset-test-${crypto.randomUUID()}`
  databaseNames.push(databaseName)
  repository = new WorkoutRepository(databaseName)
  localStorage.clear()
})

afterEach(async () => {
  vi.restoreAllMocks()
  for (const name of databaseNames.splice(0)) {
    await closeWorkoutDatabase(name)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
  }
})

async function populate() {
  await repository.ensureStarterExercises()
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, seedPlannedSets: true })
  await repository.createTemplateFolder('Push days')
  await repository.createTemplate({ name: 'Template', exercises: [{ exerciseId: exercise.id, targetSets: [{ reps: 5 }] }] })
  await repository.saveTheme('dark')
}

describe('deleteAllData', () => {
  it('empties every object store in one transaction', async () => {
    await populate()
    const db = await openWorkoutDatabase(databaseName)
    for (const store of db.objectStoreNames) expect(await db.count(store), store).toBeGreaterThan(0)

    await repository.deleteAllData()

    for (const store of db.objectStoreNames) expect(await db.count(store), store).toBe(0)
    expect(await repository.getActiveWorkout()).toBeUndefined()
    expect(await repository.getPreferences()).not.toHaveProperty('theme')
  })

  it('clears all seven stores through a single readwrite transaction', async () => {
    const clear = vi.fn(async () => undefined)
    const transaction = vi.fn(() => ({ objectStore: () => ({ clear }), done: Promise.resolve() }))
    await deleteAllData({ transaction } as never, localStorage)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(transaction).toHaveBeenCalledWith(
      expect.arrayContaining(['exercises', 'workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders', 'preferences']), 'readwrite',
    )
    expect(clear).toHaveBeenCalledTimes(7)
  })

  it('re-seeds the starter exercises afterwards', async () => {
    expect(await repository.ensureStarterExercises()).toBe(true)
    const starterCount = (await repository.listExercises(true)).length
    expect(starterCount).toBeGreaterThan(0)

    await repository.deleteAllData()
    expect(await repository.listExercises(true)).toHaveLength(0)

    expect(await repository.ensureStarterExercises()).toBe(true)
    expect(await repository.listExercises(true)).toHaveLength(starterCount)
  })

  it('removes only strong-at-home localStorage keys', async () => {
    localStorage.setItem('strong-at-home-theme', 'dark')
    localStorage.setItem('strong-at-home-stopwatch:abc', '123')
    localStorage.setItem('strong-at-home-rest-timer:set-1', '456')
    localStorage.setItem('strong-at-home-last-export', 'x')
    localStorage.setItem('other-app-key', 'keep')
    await repository.deleteAllData()
    expect(Object.keys(localStorage)).toEqual(['other-app-key'])
  })

  it('keeps data and local settings when the database transaction fails', async () => {
    await populate()
    localStorage.setItem('strong-at-home-theme', 'dark')
    const db = await openWorkoutDatabase(databaseName)
    const failing = { transaction: () => { throw new Error('Quota exceeded') } }
    await expect(deleteAllData(failing as never, localStorage)).rejects.toThrow('Quota exceeded')
    expect(await db.count('workouts')).toBe(1)
    expect(localStorage.getItem('strong-at-home-theme')).toBe('dark')
  })

  it('still succeeds when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('denied') })
    localStorage.setItem('strong-at-home-theme', 'dark')
    await expect(repository.deleteAllData()).resolves.toBeUndefined()
  })
})

describe('removeAppLocalStorage', () => {
  it('does not throw when the storage object itself throws', () => {
    const broken = { get length(): number { throw new Error('denied') } } as unknown as Storage
    expect(() => removeAppLocalStorage(broken)).not.toThrow()
  })
})
