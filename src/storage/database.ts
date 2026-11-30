import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { reportStorageError } from '../storageErrors'
import type { AppPreferences, Exercise, SetEntry, TemplateFolder, Workout, WorkoutExercise, WorkoutTemplate } from '../domain/types'

export const DATABASE_NAME = 'strong-at-home'
export const DATABASE_VERSION = 5
const BLOCKED_GRACE_MS = 3_000

export class DatabaseBlockedError extends Error {
  constructor() {
    super('Strong at Home is open in another tab. Close other tabs or reload to finish updating.')
    this.name = 'DatabaseBlockedError'
  }
}

interface StrongAtHomeDatabase extends DBSchema {
  exercises: {
    key: string
    value: Exercise
    indexes: { 'by-name': string; 'by-archived': number }
  }
  workouts: {
    key: string
    value: Workout
    indexes: { 'by-started-at': string; 'by-template': string }
  }
  workoutExercises: {
    key: string
    value: WorkoutExercise
    indexes: { 'by-workout': string; 'by-exercise': string }
  }
  sets: {
    key: string
    value: SetEntry
    indexes: { 'by-workout-exercise': string }
  }
  preferences: {
    key: string
    value: AppPreferences
  }
  templates: {
    key: string
    value: WorkoutTemplate
    indexes: { 'by-name': string }
  }
  templateFolders: {
    key: string
    value: TemplateFolder
    indexes: { 'by-order': number }
  }
}

const openDatabases = new Map<string, Promise<IDBPDatabase<StrongAtHomeDatabase>>>()

export function openWorkoutDatabase(name = DATABASE_NAME): Promise<IDBPDatabase<StrongAtHomeDatabase>> {
  const existing = openDatabases.get(name)
  if (existing) return existing

  let blockedTimer: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  const stopGracePeriod = () => {
    clearTimeout(blockedTimer)
    blockedTimer = undefined
  }
  const evict = () => {
    if (openDatabases.get(name) === opening) openDatabases.delete(name)
  }
  let rejectBlocked: ((error: DatabaseBlockedError) => void) | undefined
  const blockedOpen = new Promise<never>((_resolve, reject) => { rejectBlocked = reject })

  const nativeOpen = openDB<StrongAtHomeDatabase>(name, DATABASE_VERSION, {
    blocked() {
      if (blockedTimer !== undefined) return
      blockedTimer = setTimeout(() => {
        timedOut = true
        const error = new DatabaseBlockedError()
        reportStorageError(error) // Screens keep their own messages; the app-level banner shows the real cause.
        rejectBlocked?.(error)
      }, BLOCKED_GRACE_MS)
    },
    blocking(_current, _next, event) {
      // This is the native versionchange event on the connection that must close.
      if (event.target instanceof IDBDatabase) event.target.close()
      evict()
    },
    upgrade(db, oldVersion, _newVersion, tx) {
      stopGracePeriod()
      // Add new stores/indexes in a new `oldVersion < N` block for each schema migration.
      if (oldVersion < 1) {
        const exercises = db.createObjectStore('exercises', { keyPath: 'id' })
        exercises.createIndex('by-name', 'name')
        exercises.createIndex('by-archived', 'archived')

        const workouts = db.createObjectStore('workouts', { keyPath: 'id' })
        workouts.createIndex('by-started-at', 'startedAt')

        const workoutExercises = db.createObjectStore('workoutExercises', { keyPath: 'id' })
        workoutExercises.createIndex('by-workout', 'workoutId')
        workoutExercises.createIndex('by-exercise', 'exerciseId')

        const sets = db.createObjectStore('sets', { keyPath: 'id' })
        sets.createIndex('by-workout-exercise', 'workoutExerciseId')

        db.createObjectStore('preferences', { keyPath: 'id' })
      }

      if (oldVersion < 3) {
        const templates = db.createObjectStore('templates', { keyPath: 'id' })
        templates.createIndex('by-name', 'name')
      }

      if (oldVersion < 4) {
        const folders = db.createObjectStore('templateFolders', { keyPath: 'id' })
        folders.createIndex('by-order', 'order')
        tx.objectStore('workouts').createIndex('by-template', 'templateId')
      }

      if (oldVersion < 5) {
        const backfillCompletedSets = async () => {
          for await (const cursor of tx.objectStore('sets')) {
            const set = cursor.value
            if (set.completedAt === undefined) await cursor.update({ ...set, completedAt: set.createdAt })
          }
        }
        void tx.done.catch(() => {})
        void backfillCompletedSets().catch(() => {
          try {
            tx.abort()
          } catch {
            // A failed IndexedDB request may have already aborted the upgrade.
          }
        })
      }
    },
  })
  const opening = Promise.race([nativeOpen.then((db) => {
    // IndexedDB cannot cancel a queued open. Do not keep a connection delivered after rejection.
    if (timedOut) db.close()
    return db
  }).finally(stopGracePeriod), blockedOpen])
  openDatabases.set(name, opening)
  void opening.catch(evict)
  return opening
}

/** Intended for isolated tests; production code should keep the shared connection open. */
export async function closeWorkoutDatabase(name = DATABASE_NAME): Promise<void> {
  const opening = openDatabases.get(name)
  if (!opening) return
  openDatabases.delete(name)
  const db = await opening
  db.close()
}
