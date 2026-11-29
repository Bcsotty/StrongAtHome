import { createId, nowIso } from '../domain/ids'
import type { SetEntry, SetEntryDraft, TemplateSetTarget, WorkoutExercise } from '../domain/types'
import { assertValid, validateSetEntry } from '../domain/validation'
import { usesLoad, usesReps, usesTime } from '../measurement'
import { openWorkoutDatabase } from './database'
import { compareOrder, historyStores, readPreviousSets, type HistoryStores, type HistoryTransaction, type PreviousSetOptions } from './workoutHistory'

export type SetCompletionValues = Pick<TemplateSetTarget, 'reps' | 'durationSeconds' | 'loadAdjustmentKg'>

function buildPlannedSet(
  exercise: WorkoutExercise, order: number, values: TemplateSetTarget | undefined, restPreference: number | undefined, timestamp: string,
): SetEntry {
  const entry: SetEntry = {
    id: createId(),
    workoutExerciseId: exercise.id,
    order,
    reps: values?.reps,
    durationSeconds: values?.durationSeconds,
    loadAdjustmentKg: values?.loadAdjustmentKg,
    restSecondsAfter: values?.restSecondsAfter ?? exercise.defaultRestSeconds ?? restPreference ?? 90,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  return assertValid(entry, (value) => validateSetEntry(value, exercise.measurementModeSnapshot))
}

/** Builds and validates rows before the caller queues any writes. */
export function buildSeededSets(
  exercise: WorkoutExercise, previous: SetEntry[], restPreference: number | undefined, timestamp: string, targets?: TemplateSetTarget[],
): SetEntry[] {
  const count = Math.max(1, targets?.length ?? previous.length)
  const mode = exercise.measurementModeSnapshot
  return Array.from({ length: count }, (_, order) => {
    const target = targets?.[order]
    const values = previous[order] ?? target
    return buildPlannedSet(exercise, order, {
      reps: usesReps(mode) ? values?.reps : undefined,
      durationSeconds: usesTime(mode) ? values?.durationSeconds : undefined,
      loadAdjustmentKg: usesLoad(mode) ? values?.loadAdjustmentKg : undefined,
      restSecondsAfter: target?.restSecondsAfter,
    }, restPreference, timestamp)
  })
}

async function requireActiveExercise<Stores extends HistoryStores>(tx: HistoryTransaction<Stores>, id: string): Promise<WorkoutExercise> {
  const exercise = await tx.objectStore('workoutExercises').get(id)
  if (!exercise) throw new Error('Workout exercise not found.')
  const workout = await tx.objectStore('workouts').get(exercise.workoutId)
  if (!workout) throw new Error('Workout not found.')
  if (workout.completedAt !== undefined) throw new Error('This workout is already completed.')
  return exercise
}

export class SetRepository {
  private readonly databaseName?: string

  constructor(databaseName?: string) {
    this.databaseName = databaseName
  }

  private database() {
    return openWorkoutDatabase(this.databaseName)
  }

  private async writeSet(entry: SetEntry): Promise<SetEntry> {
    const tx = (await this.database()).transaction(['workoutExercises', 'sets'], 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    const workoutExercise = await tx.objectStore('workoutExercises').get(entry.workoutExerciseId)
    if (!workoutExercise) throw new Error('Workout exercise not found.')
    assertValid(entry, (value) => validateSetEntry(value, workoutExercise.measurementModeSnapshot))
    await Promise.all([tx.objectStore('sets').put(entry), done])
    return entry
  }

  async saveSet(draft: SetEntryDraft): Promise<SetEntry> {
    const timestamp = nowIso()
    return this.writeSet({ ...draft, id: createId(), createdAt: timestamp, updatedAt: timestamp, completedAt: draft.completedAt ?? timestamp })
  }

  async updateSet(entry: SetEntry): Promise<void> {
    await this.writeSet({ ...entry, updatedAt: nowIso() })
  }

  async listSets(workoutExerciseId: string): Promise<SetEntry[]> {
    const db = await this.database()
    return (await db.getAllFromIndex('sets', 'by-workout-exercise', workoutExerciseId)).sort(compareOrder)
  }

  async deleteSet(id: string): Promise<void> {
    await (await this.database()).delete('sets', id)
  }

  /** Deletes a set and renumbers its siblings to 0..n-1 atomically; returns the remaining sets in order. */
  async deleteSetAndRenumber(id: string): Promise<SetEntry[]> {
    const tx = (await this.database()).transaction('sets', 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    try {
      const store = tx.store
      const target = await store.get(id)
      if (!target) throw new Error('Set not found. It may already have been deleted.')
      await store.delete(id)
      const siblings = (await store.index('by-workout-exercise').getAll(target.workoutExerciseId)).sort(compareOrder)
      const timestamp = nowIso()
      const renumbered = siblings.map((set, order) => set.order === order ? set : { ...set, order, updatedAt: timestamp })
      await Promise.all(renumbered.filter((set, index) => set !== siblings[index]).map((set) => store.put(set)))
      await done
      return renumbered
    } catch (error) {
      try {
        tx.abort()
      } catch {
        // IndexedDB may already have aborted on a failed request.
      }
      await done.catch(() => {})
      throw error
    }
  }

  async addPlannedSet(workoutExerciseId: string, values?: TemplateSetTarget): Promise<SetEntry> {
    const tx = (await this.database()).transaction([...historyStores, 'preferences'], 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    const exercise = await requireActiveExercise(tx, workoutExerciseId)
    const store = tx.objectStore('sets')
    const [siblings, preferences] = await Promise.all([
      store.index('by-workout-exercise').getAll(workoutExerciseId),
      tx.objectStore('preferences').get('app'),
    ])
    const order = siblings.reduce((max, set) => Math.max(max, set.order), -1) + 1
    const set = buildPlannedSet(exercise, order, values, preferences?.defaultRestSeconds, nowIso())
    await Promise.all([store.add(set), done])
    return set
  }

  async setSetCompletion(setId: string, completed: boolean, values?: SetCompletionValues): Promise<SetEntry> {
    const tx = (await this.database()).transaction(historyStores, 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    const store = tx.objectStore('sets')
    const set = await store.get(setId)
    if (!set) throw new Error('Set not found. It may already have been deleted.')
    const exercise = await requireActiveExercise(tx, set.workoutExerciseId)
    const timestamp = nowIso()
    const updated: SetEntry = { ...set, ...values, completedAt: completed ? timestamp : undefined, updatedAt: timestamp }
    assertValid(updated, (value) => validateSetEntry(value, exercise.measurementModeSnapshot))
    await Promise.all([store.put(updated), done])
    return updated
  }

  async listPreviousSets(exerciseId: string, options?: PreviousSetOptions): Promise<SetEntry[]> {
    return (await this.listPreviousSetsForExercises([exerciseId], options))[exerciseId]
  }

  async listPreviousSetsForExercises(exerciseIds: string[], options?: PreviousSetOptions): Promise<Record<string, SetEntry[]>> {
    const tx = (await this.database()).transaction(historyStores)
    const [sets] = await Promise.all([readPreviousSets(tx, exerciseIds, options), tx.done])
    return sets
  }

  async getRecentSetForExercise(exerciseId: string): Promise<SetEntry | undefined> {
    const db = await this.database()
    const workoutExercises = await db.getAllFromIndex('workoutExercises', 'by-exercise', exerciseId)
    const completedEntries = await Promise.all(workoutExercises.map(async (entry) => {
      const workout = await db.get('workouts', entry.workoutId)
      if (!workout?.completedAt) return []
      return (await this.listSets(entry.id)).filter((set) => set.completedAt !== undefined)
    }))
    return completedEntries.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  }
}
