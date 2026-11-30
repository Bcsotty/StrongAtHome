import { createId, nowIso } from '../domain/ids'
import type { SetEntry, SetEntryDraft, TemplateSetTarget, Workout, WorkoutExercise } from '../domain/types'
import { assertValid, MAX_SETS_PER_WORKOUT_EXERCISE, validateSetEntry, validateWorkout } from '../domain/validation'
import { usesLoad, usesReps, usesTime } from '../measurement'
import { openWorkoutDatabase } from './database'
import { compareOrder, historyStores, readPreviousSets, type HistoryStores, type HistoryTransaction, type PreviousSetOptions } from './workoutHistory'
import { assertWorkoutSetLimits, countWorkoutSets } from './workoutSetLimits'

export type SetCompletionValues = Pick<TemplateSetTarget, 'reps' | 'durationSeconds' | 'loadAdjustmentKg'>
export type SetCounts = { incomplete: number; completed: number }
export type FinishWorkoutResult = { workout: Workout; discardedSetCount: number; removedExerciseCount: number }

export class NoCompletedSetsError extends Error {
  constructor() {
    super('Complete at least one set before finishing the workout.')
    this.name = 'NoCompletedSetsError'
  }
}

function renumberSet(set: SetEntry, order: number, timestamp: string): SetEntry {
  return set.order === order ? set : { ...set, order, updatedAt: timestamp }
}

async function readWorkoutSets(tx: HistoryTransaction<typeof historyStores>, workoutId: string) {
  const exercises = await tx.objectStore('workoutExercises').index('by-workout').getAllKeys(workoutId)
  const sets = tx.objectStore('sets').index('by-workout-exercise')
  return Promise.all(exercises.map(async (id) => ({ id, sets: await sets.getAll(id) })))
}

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
  exercise: WorkoutExercise, previous: SetEntry[], restPreference: number | undefined, timestamp: string,
  remaining: number, targets?: TemplateSetTarget[],
): SetEntry[] {
  const count = Math.min(Math.max(1, targets?.length ?? previous.length), MAX_SETS_PER_WORKOUT_EXERCISE, remaining)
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

  private async writeSet(entry: SetEntry, adding = false): Promise<SetEntry> {
    const tx = (await this.database()).transaction(historyStores, 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    const workoutExercise = await tx.objectStore('workoutExercises').get(entry.workoutExerciseId)
    if (!workoutExercise) throw new Error('Workout exercise not found.')
    const store = tx.objectStore('sets')
    const workout = adding ? await tx.objectStore('workouts').get(workoutExercise.workoutId) : undefined
    if (adding && workout?.completedAt === undefined) {
      const [exerciseCount, workoutCount] = await Promise.all([
        store.index('by-workout-exercise').count(workoutExercise.id), countWorkoutSets(tx, workoutExercise.workoutId),
      ])
      assertWorkoutSetLimits(exerciseCount + 1, workoutCount + 1)
    }
    assertValid(entry, (value) => validateSetEntry(value, workoutExercise.measurementModeSnapshot))
    await Promise.all([adding ? store.add(entry) : store.put(entry), done])
    return entry
  }

  async saveSet(draft: SetEntryDraft): Promise<SetEntry> {
    const timestamp = nowIso()
    return this.writeSet({ ...draft, id: createId(), createdAt: timestamp, updatedAt: timestamp, completedAt: draft.completedAt ?? timestamp }, true)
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
      const renumbered = siblings.map((set, order) => renumberSet(set, order, timestamp))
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
    const [siblings, preferences, workoutCount] = await Promise.all([
      store.index('by-workout-exercise').getAll(workoutExerciseId),
      tx.objectStore('preferences').get('app'),
      countWorkoutSets(tx, exercise.workoutId),
    ])
    assertWorkoutSetLimits(siblings.length + 1, workoutCount + 1)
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
    const updated: SetEntry = { ...set, completedAt: completed ? timestamp : undefined, updatedAt: timestamp }
    if (values) {
      if (Object.hasOwn(values, 'reps')) updated.reps = values.reps
      if (Object.hasOwn(values, 'durationSeconds')) updated.durationSeconds = values.durationSeconds
      if (Object.hasOwn(values, 'loadAdjustmentKg')) updated.loadAdjustmentKg = values.loadAdjustmentKg
    }
    assertValid(updated, (value) => validateSetEntry(value, exercise.measurementModeSnapshot))
    await Promise.all([store.put(updated), done])
    return updated
  }

  async countIncompleteSets(workoutId: string): Promise<SetCounts> {
    const tx = (await this.database()).transaction(historyStores)
    const [groups] = await Promise.all([readWorkoutSets(tx, workoutId), tx.done])
    const counts: SetCounts = { incomplete: 0, completed: 0 }
    for (const { sets } of groups) {
      for (const set of sets) counts[set.completedAt === undefined ? 'incomplete' : 'completed']++
    }
    return counts
  }

  async finishWorkout(workoutId: string): Promise<FinishWorkoutResult> {
    const tx = (await this.database()).transaction(historyStores, 'readwrite')
    const done = tx.done
    void done.catch(() => {})
    const workouts = tx.objectStore('workouts')
    const [workout, groups] = await Promise.all([workouts.get(workoutId), readWorkoutSets(tx, workoutId)])
    if (!workout) throw new Error('Workout not found.')
    if (!groups.some(({ sets }) => sets.some((set) => set.completedAt !== undefined))) {
      throw new NoCompletedSetsError()
    }

    const timestamp = nowIso()
    const updated = assertValid({ ...workout, completedAt: timestamp, updatedAt: timestamp }, validateWorkout)
    const exercises = tx.objectStore('workoutExercises')
    const store = tx.objectStore('sets')
    const requests: Promise<unknown>[] = []
    let discardedSetCount = 0
    let removedExerciseCount = 0
    for (const { id, sets } of groups) {
      let order = 0
      for (const set of sets.sort(compareOrder)) {
        if (set.completedAt === undefined) {
          requests.push(store.delete(set.id))
          discardedSetCount++
        } else {
          const renumbered = renumberSet(set, order++, timestamp)
          if (renumbered !== set) requests.push(store.put(renumbered))
        }
      }
      if (order === 0) {
        requests.push(exercises.delete(id))
        removedExerciseCount++
      }
    }
    await Promise.all([...requests, workouts.put(updated), done])
    return { workout: updated, discardedSetCount, removedExerciseCount }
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
