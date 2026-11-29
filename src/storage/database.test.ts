import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

const databaseNames: string[] = []

async function createVersionOneDatabase(equipment: string): Promise<string> {
  const name = `migration-test-${crypto.randomUUID()}`
  databaseNames.push(name)
  const request = indexedDB.open(name, 1)

  await new Promise<void>((resolve, reject) => {
    request.onupgradeneeded = () => {
      const db = request.result
      const exercises = db.createObjectStore('exercises', { keyPath: 'id' })
      exercises.createIndex('by-name', 'name')
      exercises.createIndex('by-archived', 'archived')
      db.createObjectStore('workouts', { keyPath: 'id' }).createIndex('by-started-at', 'startedAt')
      const workoutExercises = db.createObjectStore('workoutExercises', { keyPath: 'id' })
      workoutExercises.createIndex('by-workout', 'workoutId')
      workoutExercises.createIndex('by-exercise', 'exerciseId')
      db.createObjectStore('sets', { keyPath: 'id' }).createIndex('by-workout-exercise', 'workoutExerciseId')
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
  it('adds the workout templates store while preserving earlier exercise records', async () => {
    const name = await createVersionOneDatabase('Bodyweight')
    const db = await openWorkoutDatabase(name)

    expect(db.objectStoreNames.contains('templates')).toBe(true)
    expect((await db.get('exercises', 'legacy-exercise'))?.name).toBe('Legacy movement')
  })

  it('normalizes the previous dumbbell spellings to the selected Dumbell label', async () => {
    const name = await createVersionOneDatabase('Dumbell')
    await openWorkoutDatabase(name)
    const exercise = await new WorkoutRepository(name).getExercise('legacy-exercise')

    expect(exercise?.equipment).toBe('Dumbell')
  })

  it('preserves unsupported legacy labels in notes instead of dropping them', async () => {
    const name = await createVersionOneDatabase('Resistance band')
    await openWorkoutDatabase(name)
    const exercise = await new WorkoutRepository(name).getExercise('legacy-exercise')

    expect(exercise?.equipment).toBeUndefined()
    expect(exercise?.notes).toContain('Previous equipment label: Resistance band')
  })
})
