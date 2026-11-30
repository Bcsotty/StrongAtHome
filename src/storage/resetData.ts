import type { openWorkoutDatabase } from './database'

type Database = Awaited<ReturnType<typeof openWorkoutDatabase>>

const LOCAL_STORAGE_PREFIX = 'strong-at-home'
const DATA_STORES = ['exercises', 'workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders', 'preferences'] as const

/** Removes every localStorage key the app owns (theme, rest alerts, timers, backup reminder, ...). Best effort. */
export function removeAppLocalStorage(storage: Storage = localStorage): void {
  try {
    const keys: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(LOCAL_STORAGE_PREFIX)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  } catch {
    // Storage can be blocked or throw; the IndexedDB data is already gone, so do not fail the reset.
  }
}

/**
 * Wipes all user data on this device: every object store in one atomic transaction, then the app's
 * localStorage keys. The service-worker cache is deliberately left alone so the app still works offline.
 * If the transaction fails nothing is changed and the error is rethrown.
 */
export async function deleteAllData(db: Database, storage: Storage = localStorage): Promise<void> {
  const tx = db.transaction([...DATA_STORES], 'readwrite')
  const done = tx.done
  void done.catch(() => {})
  await Promise.all([...DATA_STORES.map((store) => tx.objectStore(store).clear()), done])
  removeAppLocalStorage(storage)
}
