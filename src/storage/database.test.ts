import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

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
