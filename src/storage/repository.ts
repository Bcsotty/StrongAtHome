import { createId, nowIso } from '../domain/ids'
import { buildStarterExerciseRecords, legacyStarterCategories } from '../domain/starterExercises'
import type {
  AppPreferences,
  ExercisePersonalBests,
  Exercise,
  LoadUnit,
  SetEntry,
  SetEntryDraft,
  ThemePreference,
  Workout,
  WorkoutExercise,
  WorkoutTemplate,
} from '../domain/types'
import { assertValid, validateExercise, validateSetEntry, validateWorkout, validateWorkoutExercise, validateWorkoutTemplate } from '../domain/validation'
import { openWorkoutDatabase } from './database'

export class WorkoutRepository {
  private readonly databaseName?: string

  constructor(databaseName?: string) {
    this.databaseName = databaseName
  }

  private database() {
    return openWorkoutDatabase(this.databaseName)
  }

  private normalizeLegacyEquipment(exercise: Exercise): { exercise: Exercise; changed: boolean } {
    const rawEquipment: unknown = exercise.equipment
    if (rawEquipment === undefined || rawEquipment === 'Dumbell' || rawEquipment === 'Barbell' || rawEquipment === 'Bodyweight') {
      return { exercise, changed: false }
    }

    const legacyLabel = typeof rawEquipment === 'string' ? rawEquipment.trim() : ''
    const normalized = legacyLabel.toLocaleLowerCase()
    const equipment = normalized === 'dumbbell' || normalized === 'dumbell' || normalized === 'dumbbells'
      ? 'Dumbell'
      : normalized === 'barbell' || normalized === 'barbells'
        ? 'Barbell'
        : normalized === 'bodyweight' || normalized === 'body weight'
          ? 'Bodyweight'
          : undefined
    const notes = legacyLabel && !equipment
      ? [exercise.notes, `Previous equipment label: ${legacyLabel}`].filter(Boolean).join('\n')
      : exercise.notes
    const normalizedExercise: Exercise = { ...exercise, equipment, notes }
    return { exercise: normalizedExercise, changed: true }
  }

  async getExercise(id: string): Promise<Exercise | undefined> {
    const db = await this.database()
    const exercise = await db.get('exercises', id)
    if (!exercise) return undefined
    const normalized = this.normalizeLegacyEquipment(exercise)
    if (normalized.changed) await db.put('exercises', normalized.exercise)
    return normalized.exercise
  }

  async listExercises(includeArchived = false): Promise<Exercise[]> {
    const db = await this.database()
    const exercises = await Promise.all((await db.getAll('exercises')).map(async (exercise) => {
      const normalized = this.normalizeLegacyEquipment(exercise)
      if (normalized.changed) await db.put('exercises', normalized.exercise)
      return normalized.exercise
    }))
    return exercises
      .filter((exercise) => includeArchived || !exercise.archived)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async saveExercise(exercise: Exercise): Promise<void> {
    assertValid(exercise, validateExercise)
    await (await this.database()).put('exercises', exercise)
  }

  async ensureStarterExercises(): Promise<boolean> {
    const db = await this.database()
    const tx = db.transaction(['exercises', 'preferences'], 'readwrite')
    const exercisesStore = tx.objectStore('exercises')
    const preferencesStore = tx.objectStore('preferences')
    const preferences = await preferencesStore.get('app')
    const seededIds = new Set(preferences?.starterExerciseIds ?? [])
    const starters = buildStarterExerciseRecords(nowIso())
    let inserted = false
    for (const exercise of starters) {
      if (seededIds.has(exercise.id)) continue

      const existing = await exercisesStore.get(exercise.id)
      if (!existing) {
        await exercisesStore.add(exercise)
        inserted = true
      } else if (legacyStarterCategories[exercise.id] === existing.category) {
        await exercisesStore.put({ ...existing, category: exercise.category })
      }
      seededIds.add(exercise.id)
    }

    await preferencesStore.put({
      id: 'app',
      loadUnit: preferences?.loadUnit ?? 'kg',
      starterExerciseIds: [...seededIds],
    })
    await tx.done
    return inserted
  }

  async deleteExercise(id: string): Promise<void> {
    const db = await this.database()
    const tx = db.transaction(['exercises', 'workoutExercises'], 'readwrite')
    const linkedEntries = await tx.objectStore('workoutExercises').index('by-exercise').count(id)
    if (linkedEntries > 0) {
      await tx.done
      throw new Error('This exercise is referenced by saved workout history. Archive it instead.')
    }
    await tx.objectStore('exercises').delete(id)
    await tx.done
  }

  async getWorkout(id: string): Promise<Workout | undefined> {
    return (await this.database()).get('workouts', id)
  }

  async listWorkouts(): Promise<Workout[]> {
    return (await this.database()).getAll('workouts').then((items) => items.sort((a, b) => b.startedAt.localeCompare(a.startedAt)))
  }

  async getActiveWorkout(): Promise<Workout | undefined> {
    return (await this.listWorkouts()).find((workout) => workout.completedAt === undefined)
  }

  async startOrResumeWorkout(name?: string): Promise<Workout> {
    const db = await this.database()
    const workouts = await db.getAll('workouts')
    const active = workouts.find((workout) => workout.completedAt === undefined)
    if (active) return active

    const timestamp = nowIso()
    const workout: Workout = {
      id: createId(),
      name: name?.trim() || undefined,
      startedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    assertValid(workout, validateWorkout)
    await db.add('workouts', workout)
    return workout
  }

  async listTemplates(): Promise<WorkoutTemplate[]> {
    return (await this.database()).getAll('templates').then((items) => items.sort((a, b) => a.name.localeCompare(b.name)))
  }

  async saveTemplate(template: WorkoutTemplate): Promise<void> {
    assertValid(template, validateWorkoutTemplate)
    await (await this.database()).put('templates', template)
  }

  async createTemplateFromWorkout(workoutId: string, name: string): Promise<WorkoutTemplate> {
    const workout = await this.getWorkout(workoutId)
    if (!workout) throw new Error('Workout not found.')
    if (!name.trim()) throw new Error('Template name is required.')
    const entries = await this.listWorkoutExercises(workoutId)
    const preferences = await this.getPreferences()
    const exercises = await Promise.all(entries.map(async (entry, order) => {
      const sets = await this.listSets(entry.id)
      return {
        id: createId(),
        exerciseId: entry.exerciseId,
        order,
        exerciseNameSnapshot: entry.exerciseNameSnapshot,
        measurementModeSnapshot: entry.measurementModeSnapshot,
        defaultRestSeconds: entry.defaultRestSeconds ?? preferences.defaultRestSeconds ?? 90,
        targetSets: sets.length > 0 ? sets.map((set) => ({
          reps: set.reps,
          durationSeconds: set.durationSeconds,
          loadAdjustmentKg: set.loadAdjustmentKg,
          restSecondsAfter: set.restSecondsAfter,
        })) : entry.targetSets ?? [],
      }
    }))
    const timestamp = nowIso()
    const template: WorkoutTemplate = {
      id: createId(),
      name: name.trim(),
      exercises,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.saveTemplate(template)
    return template
  }

  async deleteTemplate(id: string): Promise<void> {
    await (await this.database()).delete('templates', id)
  }

  async startWorkoutFromTemplate(templateId: string, workoutName?: string): Promise<Workout> {
    const db = await this.database()
    const restPreference = (await this.getPreferences()).defaultRestSeconds ?? 90
    const tx = db.transaction(['templates', 'workouts', 'workoutExercises'], 'readwrite')
    const [template, workouts] = await Promise.all([
      tx.objectStore('templates').get(templateId),
      tx.objectStore('workouts').getAll(),
    ])
    if (!template) {
      await tx.done
      throw new Error('Template not found.')
    }
    const active = workouts.find((workout) => workout.completedAt === undefined)
    if (active) {
      await tx.done
      return active
    }

    const timestamp = nowIso()
    const workout: Workout = {
      id: createId(),
      name: workoutName?.trim() || template.name,
      startedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    assertValid(workout, validateWorkout)
    const workoutExercises = template.exercises.map((exercise) => ({
      id: createId(),
      workoutId: workout.id,
      exerciseId: exercise.exerciseId,
      order: exercise.order,
      exerciseNameSnapshot: exercise.exerciseNameSnapshot,
      measurementModeSnapshot: exercise.measurementModeSnapshot,
      targetSets: exercise.targetSets,
      defaultRestSeconds: exercise.defaultRestSeconds ?? restPreference,
    }))
    workoutExercises.forEach((entry) => assertValid(entry, validateWorkoutExercise))
    await tx.objectStore('workouts').add(workout)
    await Promise.all(workoutExercises.map((entry) => tx.objectStore('workoutExercises').add(entry)))
    await tx.done
    return workout
  }

  async getExercisePersonalBests(exerciseId: string): Promise<ExercisePersonalBests> {
    const db = await this.database()
    const workoutExercises = await db.getAllFromIndex('workoutExercises', 'by-exercise', exerciseId)
    const bests: ExercisePersonalBests = {}
    for (const entry of workoutExercises) {
      const workout = await db.get('workouts', entry.workoutId)
      if (!workout?.completedAt) continue
      for (const set of await this.listSets(entry.id)) {
        bests.completedSetCount = (bests.completedSetCount ?? 0) + 1
        if (set.reps !== undefined) bests.totalReps = (bests.totalReps ?? 0) + set.reps
        if (set.durationSeconds !== undefined) bests.totalDurationSeconds = (bests.totalDurationSeconds ?? 0) + set.durationSeconds
        if (set.reps !== undefined) bests.maxReps = Math.max(bests.maxReps ?? 0, set.reps)
        if (set.durationSeconds !== undefined) bests.longestDurationSeconds = Math.max(bests.longestDurationSeconds ?? 0, set.durationSeconds)
        if (set.loadAdjustmentKg !== undefined) bests.greatestLoadAdjustmentKg = Math.max(bests.greatestLoadAdjustmentKg ?? Number.NEGATIVE_INFINITY, set.loadAdjustmentKg)
      }
    }
    return bests
  }

  async saveWorkout(workout: Workout): Promise<void> {
    assertValid(workout, validateWorkout)
    await (await this.database()).put('workouts', workout)
  }

  async updateWorkoutDetails(id: string, updates: Pick<Workout, 'name' | 'notes'>): Promise<Workout> {
    const db = await this.database()
    const workout = await db.get('workouts', id)
    if (!workout) throw new Error('Workout not found.')
    const updated: Workout = { ...workout, ...updates, updatedAt: nowIso() }
    assertValid(updated, validateWorkout)
    await db.put('workouts', updated)
    return updated
  }

  async completeWorkout(id: string): Promise<Workout> {
    const db = await this.database()
    const workout = await db.get('workouts', id)
    if (!workout) throw new Error('Workout not found.')
    const timestamp = nowIso()
    const completed: Workout = { ...workout, completedAt: timestamp, updatedAt: timestamp }
    assertValid(completed, validateWorkout)
    await db.put('workouts', completed)
    return completed
  }

  async deleteWorkout(id: string): Promise<void> {
    const db = await this.database()
    const tx = db.transaction(['workouts', 'workoutExercises', 'sets'], 'readwrite')
    const exerciseIds = await tx.objectStore('workoutExercises').index('by-workout').getAllKeys(id)
    const sets = tx.objectStore('sets')
    for (const exerciseId of exerciseIds) {
      const setIds = await sets.index('by-workout-exercise').getAllKeys(exerciseId)
      await Promise.all(setIds.map((setId) => sets.delete(setId)))
      await tx.objectStore('workoutExercises').delete(exerciseId)
    }
    await tx.objectStore('workouts').delete(id)
    await tx.done
  }

  async addExerciseToWorkout(input: {
    workoutId: string
    exerciseId: string
    order: number
    notes?: string
    targetSets?: WorkoutExercise['targetSets']
    defaultRestSeconds?: number
  }): Promise<WorkoutExercise> {
    const db = await this.database()
    const [workout, exercise] = await Promise.all([
      db.get('workouts', input.workoutId),
      db.get('exercises', input.exerciseId),
    ])
    if (!workout) throw new Error('Workout not found.')
    if (!exercise || exercise.archived) throw new Error('Choose an active exercise from the catalog.')
    const alreadyAdded = (await db.getAllFromIndex('workoutExercises', 'by-workout', input.workoutId))
      .some((entry) => entry.exerciseId === input.exerciseId)
    if (alreadyAdded) {
      throw new Error('This exercise is already in the workout. Add another set in its existing section.')
    }

    const entry: WorkoutExercise = {
      id: createId(),
      workoutId: input.workoutId,
      exerciseId: input.exerciseId,
      order: input.order,
      notes: input.notes,
      exerciseNameSnapshot: exercise.name,
      measurementModeSnapshot: exercise.measurementMode,
      targetSets: input.targetSets,
      defaultRestSeconds: input.defaultRestSeconds,
    }
    assertValid(entry, validateWorkoutExercise)
    await db.put('workoutExercises', entry)
    return entry
  }

  async listWorkoutExercises(workoutId: string): Promise<WorkoutExercise[]> {
    const db = await this.database()
    return (await db.getAllFromIndex('workoutExercises', 'by-workout', workoutId)).sort((a, b) => a.order - b.order)
  }

  async saveWorkoutExercise(entry: WorkoutExercise): Promise<void> {
    assertValid(entry, validateWorkoutExercise)
    await (await this.database()).put('workoutExercises', entry)
  }

  async reorderWorkoutExercises(workoutId: string, orderedIds: string[]): Promise<WorkoutExercise[]> {
    const tx = (await this.database()).transaction('workoutExercises', 'readwrite')
    const entries = await tx.store.index('by-workout').getAll(workoutId)
    if (entries.length !== orderedIds.length || new Set(orderedIds).size !== orderedIds.length) {
      await tx.done
      throw new Error('The reordered exercise list does not match this workout.')
    }
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    if (orderedIds.some((id) => !byId.has(id))) {
      await tx.done
      throw new Error('The reordered exercise list does not match this workout.')
    }
    const reordered = orderedIds.map((id, order) => ({ ...byId.get(id)!, order }))
    await Promise.all(reordered.map((entry) => tx.store.put(entry)))
    await tx.done
    return reordered
  }

  async removeWorkoutExercise(id: string): Promise<void> {
    const db = await this.database()
    const tx = db.transaction(['workoutExercises', 'sets'], 'readwrite')
    const setIds = await tx.objectStore('sets').index('by-workout-exercise').getAllKeys(id)
    await Promise.all(setIds.map((setId) => tx.objectStore('sets').delete(setId)))
    await tx.objectStore('workoutExercises').delete(id)
    await tx.done
  }

  async saveSet(draft: SetEntryDraft): Promise<SetEntry> {
    const db = await this.database()
    const workoutExercise = await db.get('workoutExercises', draft.workoutExerciseId)
    if (!workoutExercise) throw new Error('Workout exercise not found.')
    assertValid(draft, (value) => validateSetEntry(value, workoutExercise.measurementModeSnapshot))

    const timestamp = nowIso()
    const entry: SetEntry = { ...draft, id: createId(), createdAt: timestamp, updatedAt: timestamp }
    await db.put('sets', entry)
    return entry
  }

  async updateSet(entry: SetEntry): Promise<void> {
    const db = await this.database()
    const workoutExercise = await db.get('workoutExercises', entry.workoutExerciseId)
    if (!workoutExercise) throw new Error('Workout exercise not found.')
    assertValid(entry, (value) => validateSetEntry(value, workoutExercise.measurementModeSnapshot))
    await db.put('sets', { ...entry, updatedAt: nowIso() })
  }

  async listSets(workoutExerciseId: string): Promise<SetEntry[]> {
    const db = await this.database()
    return (await db.getAllFromIndex('sets', 'by-workout-exercise', workoutExerciseId)).sort((a, b) => a.order - b.order)
  }

  async deleteSet(id: string): Promise<void> {
    await (await this.database()).delete('sets', id)
  }

  async getPreferences(): Promise<AppPreferences> {
    const db = await this.database()
    return (await db.get('preferences', 'app')) ?? { id: 'app', loadUnit: 'kg' }
  }

  async saveLoadUnit(loadUnit: LoadUnit): Promise<void> {
    const preferences = await this.getPreferences()
    await (await this.database()).put('preferences', { ...preferences, loadUnit })
  }

  async saveDefaultRestSeconds(defaultRestSeconds: number): Promise<void> {
    if (!Number.isInteger(defaultRestSeconds) || defaultRestSeconds < 0) {
      throw new Error('Default rest must be a non-negative whole number of seconds.')
    }
    const preferences = await this.getPreferences()
    await (await this.database()).put('preferences', { ...preferences, defaultRestSeconds })
  }

  async saveTheme(theme: ThemePreference): Promise<void> {
    const preferences = await this.getPreferences()
    await (await this.database()).put('preferences', { ...preferences, theme })
  }

  async getRecentSetForExercise(exerciseId: string): Promise<SetEntry | undefined> {
    const db = await this.database()
    const workoutExercises = await db.getAllFromIndex('workoutExercises', 'by-exercise', exerciseId)
    const completedEntries = await Promise.all(workoutExercises.map(async (entry) => {
      const workout = await db.get('workouts', entry.workoutId)
      if (!workout?.completedAt) return []
      return this.listSets(entry.id)
    }))
    return completedEntries.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  }
}

export const workoutRepository = new WorkoutRepository()
