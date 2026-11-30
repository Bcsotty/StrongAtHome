import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeWorkoutDatabase, DatabaseBlockedError, DATABASE_VERSION, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'
import { dismissStorageBlocked, getStorageBlockedMessage } from '../storageErrors'

const databaseNames: string[] = []
const legacySet = {
  id: 'legacy', workoutExerciseId: 'entry', order: 0, reps: 5,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:01:00.000Z',
}
const secondLegacySet = { ...legacySet, id: 'second', order: 1, createdAt: legacySet.updatedAt }
const alreadyCompletedSet = { ...legacySet, id: 'marked', order: 2, completedAt: legacySet.updatedAt }

async function createLegacyDatabase(equipment: string, version = 1): Promise<string> {
  const name = `migration-test-${crypto.randomUUID()}`
  databaseNames.push(name)
  const request = indexedDB.open(name, version)

  await new Promise<void>((resolve, reject) => {
    request.onupgradeneeded = () => {
      const db = request.result
      const exercises = db.createObjectStore('exercises', { keyPath: 'id' })
      exercises.createIndex('by-name', 'name')
      exercises.createIndex('by-archived', 'archived')
      const workouts = db.createObjectStore('workouts', { keyPath: 'id' })
      workouts.createIndex('by-started-at', 'startedAt')
      if (version >= 3) {
        const startedAt = '2026-01-01T00:00:00.000Z'
        const timestamps = { createdAt: startedAt, updatedAt: startedAt }
        const templates = db.createObjectStore('templates', { keyPath: 'id' })
        templates.createIndex('by-name', 'name')
        templates.add({ ...timestamps, id: 'legacy-template', name: 'Legacy template', exercises: [] })
        workouts.add({ ...timestamps, id: 'legacy-workout', startedAt })
      }
      const workoutExercises = db.createObjectStore('workoutExercises', { keyPath: 'id' })
      workoutExercises.createIndex('by-workout', 'workoutId')
      workoutExercises.createIndex('by-exercise', 'exerciseId')
      const sets = db.createObjectStore('sets', { keyPath: 'id' })
      sets.createIndex('by-workout-exercise', 'workoutExerciseId')
      if (version >= 4) {
        db.createObjectStore('templateFolders', { keyPath: 'id' }).createIndex('by-order', 'order')
        workouts.createIndex('by-template', 'templateId')
        sets.add(legacySet)
        sets.add(secondLegacySet)
        sets.add(alreadyCompletedSet)
      }
      db.createObjectStore('preferences', { keyPath: 'id' })
      exercises.add({
        id: 'legacy-exercise',
        name: 'Legacy movement',
        measurementMode: 'reps',
        equipment,
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
    }
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
    request.onerror = () => reject(request.error)
  })
  return name
}

afterEach(async () => {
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

function openNative(name: string, version: number): Promise<IDBDatabase> {
  const request = indexedDB.open(name, version)
  return new Promise((resolve, reject) => {
    let blocked = false
    request.onsuccess = () => {
      if (blocked) request.result.close()
      else resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      blocked = true
      reject(new Error('Unexpected native database block.'))
    }
  })
}

async function openLegacyBlocker() {
  const name = await createLegacyDatabase('Bodyweight', DATABASE_VERSION - 1)
  const blocker = await openNative(name, DATABASE_VERSION - 1)
  const attempted = new Promise<void>((resolve) => { blocker.onversionchange = () => resolve() })
  return { name, blocker, attempted }
}

const realSetTimeout = globalThis.setTimeout

async function tickIndexedDb() {
  // Let the native request dispatch the blocked event before advancing the grace clock.
  await new Promise<void>((resolve) => realSetTimeout(resolve, 0))
}

it('rejects only after the blocked grace period and does not leave a late connection open', async () => {
  const { name, blocker, attempted } = await openLegacyBlocker()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const opening = openWorkoutDatabase(name)
  const result = vi.fn()
  void opening.then(result, result)
  try {
    await attempted
    await tickIndexedDb()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(result).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toHaveBeenCalledWith(expect.any(DatabaseBlockedError))
    expect(result).toHaveBeenCalledWith(expect.objectContaining({
      name: 'DatabaseBlockedError',
      message: 'Strong at Home is open in another tab. Close other tabs or reload to finish updating.',
    }))
  } finally {
    vi.useRealTimers()
    blocker.close()
    await opening.catch(() => undefined)
  }
  // A newer open would be blocked if the timed-out request leaked its eventual connection.
  const newer = await openNative(name, DATABASE_VERSION + 1)
  newer.close()
})

it('reports a blocked open app-wide, but not other open failures', async () => {
  dismissStorageBlocked()
  const { name, blocker, attempted } = await openLegacyBlocker()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const opening = openWorkoutDatabase(name)
  opening.catch(() => undefined)
  try {
    await attempted
    await tickIndexedDb()
    expect(getStorageBlockedMessage()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(3_000)
    await expect(opening).rejects.toBeInstanceOf(DatabaseBlockedError)
    expect(getStorageBlockedMessage()).toBe(new DatabaseBlockedError().message)
  } finally {
    vi.useRealTimers()
    blocker.close()
    dismissStorageBlocked()
  }

  const versioned = `upgrade-test-${crypto.randomUUID()}`
  databaseNames.push(versioned)
  await openWorkoutDatabase(versioned)
  const upgraded = await openNative(versioned, DATABASE_VERSION + 1)
  upgraded.close()
  await expect(openWorkoutDatabase(versioned)).rejects.toMatchObject({ name: 'VersionError' })
  expect(getStorageBlockedMessage()).toBeUndefined()
})

it('allows a blocked upgrade to finish if the other tab closes within the grace period', async () => {
  const { name, blocker, attempted } = await openLegacyBlocker()
  const opening = openWorkoutDatabase(name)
  try {
    await attempted
    await tickIndexedDb()
    blocker.close()
    expect((await opening).version).toBe(DATABASE_VERSION)
  } finally {
    blocker.close()
  }
})

it('closes and evicts the cached connection when a newer version needs it', async () => {
  const name = `upgrade-test-${crypto.randomUUID()}`
  databaseNames.push(name)
  const original = await openWorkoutDatabase(name)
  const upgraded = await openNative(name, DATABASE_VERSION + 1)
  try {
    expect(() => original.transaction('workouts')).toThrow()
    // A fresh v5 request learns about v6 rather than reusing the closed v5 connection.
    await expect(openWorkoutDatabase(name)).rejects.toMatchObject({ name: 'VersionError' })
  } finally {
    upgraded.close()
  }
})

describe('IndexedDB schema migration', () => {
  it('backfills each missing set completion timestamp when upgrading from v4', async () => {
    const name = await createLegacyDatabase('Bodyweight', 4)
    const db = await openWorkoutDatabase(name)

    expect(await db.get('sets', legacySet.id)).toEqual({ ...legacySet, completedAt: legacySet.createdAt })
    expect(await db.get('sets', secondLegacySet.id)).toEqual({ ...secondLegacySet, completedAt: secondLegacySet.createdAt })
    expect(await db.get('sets', alreadyCompletedSet.id)).toEqual(alreadyCompletedSet)
    expect(db.version).toBe(5)
  })

  it('upgrades v3 with folders and a template workout index without losing records', async () => {
    const name = await createLegacyDatabase('Bodyweight', 3)
    const db = await openWorkoutDatabase(name)

    expect(db.version).toBe(5)
    expect(await db.get('exercises', 'legacy-exercise')).toMatchObject({ name: 'Legacy movement' })
    expect(await db.get('templates', 'legacy-template')).toMatchObject({ name: 'Legacy template' })
    const workout = await db.get('workouts', 'legacy-workout')
    expect(workout).toMatchObject({ startedAt: '2026-01-01T00:00:00.000Z' })
    expect(await db.getAllFromIndex('templateFolders', 'by-order')).toEqual([])
    expect(await db.getAllFromIndex('workouts', 'by-template', 'legacy-template')).toEqual([])
    await db.put('workouts', { ...workout!, id: 'linked-workout', templateId: 'legacy-template' })
    expect(await db.getAllKeysFromIndex('workouts', 'by-template', 'legacy-template')).toEqual(['linked-workout'])
  })

  it('adds the workout templates store while preserving earlier exercise records', async () => {
    const name = await createLegacyDatabase('Bodyweight')
    const db = await openWorkoutDatabase(name)

    expect(db.objectStoreNames.contains('templates')).toBe(true)
    expect((await db.get('exercises', 'legacy-exercise'))?.name).toBe('Legacy movement')
  })

  it('normalizes the previous dumbbell spellings to the selected Dumbell label', async () => {
    const name = await createLegacyDatabase('Dumbell')
    await openWorkoutDatabase(name)
    const exercise = await new WorkoutRepository(name).getExercise('legacy-exercise')

    expect(exercise?.equipment).toBe('Dumbell')
  })

  it('preserves unsupported legacy labels in notes instead of dropping them', async () => {
    const name = await createLegacyDatabase('Resistance band')
    await openWorkoutDatabase(name)
    const exercise = await new WorkoutRepository(name).getExercise('legacy-exercise')

    expect(exercise?.equipment).toBeUndefined()
    expect(exercise?.notes).toContain('Previous equipment label: Resistance band')
  })
})
