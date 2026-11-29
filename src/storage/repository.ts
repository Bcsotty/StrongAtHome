import { createId, nowIso } from '../domain/ids'
import { buildStarterExerciseRecords, legacyStarterCategories } from '../domain/starterExercises'
import { calculateHomeStats } from '../domain/stats'
import type {
  AppPreferences,
  BackupFile,
  BackupFileInput,
  Exercise,
  ExerciseHistorySession,
  ExercisePersonalBests,
  HomeStats,
  ImportMode,
  LoadUnit,
  SetEntry,
  SetEntryDraft,
  TemplateFolder,
  TemplateInput,
  TemplateSummary,
  ThemePreference,
  Workout,
  WorkoutDetail,
  WorkoutExercise,
  WorkoutSummary,
  WorkoutTemplate,
} from '../domain/types'
import {
  assertTemplateExerciseLimits, assertTotalTemplateTargetSets, assertValid, MAX_DEFAULT_REST_SECONDS, MAX_TEMPLATE_NAME_LENGTH,
  validateExercise, validateSetEntry, validateWorkout, validateWorkoutExercise,
} from '../domain/validation'
import { autoWorkoutName } from '../domain/workoutNames'
import { normalizeBackup } from './backup'
import { openWorkoutDatabase } from './database'
import { TemplateRepository } from './templateRepository'

const historyStores = ['workouts', 'workoutExercises', 'sets'] as const
const backupStores = [...historyStores, 'exercises', 'templates', 'templateFolders', 'preferences'] as const

function recordsById<T extends { id: string }>(
  existing: readonly T[], incoming: readonly T[], ownership?: { parentKey: keyof T; label: string; parentLabel: string },
): Map<string, T> {
  const records = new Map(existing.map((record) => [record.id, record]))
  for (const record of incoming) {
    const previous = records.get(record.id)
    if (previous && ownership && previous[ownership.parentKey] !== record[ownership.parentKey]) {
      throw new Error(`Cannot merge ${ownership.label} "${record.id}": cannot move it to a different ${ownership.parentLabel}.`)
    }
    records.set(record.id, record)
  }
  return records
}

function mergePreferences(existing?: AppPreferences, incoming?: AppPreferences): AppPreferences | undefined {
  if (!existing || !incoming?.starterExerciseIds) return existing ?? incoming
  return {
    ...existing,
    starterExerciseIds: [...new Set([...(existing.starterExerciseIds ?? []), ...incoming.starterExerciseIds])],
  }
}

// Backups may legitimately carry legacy rest defaults above the current limit; clamp on write so
// the Settings and Logger inputs can always re-save the stored value.
function clampRestPreference(preferences?: AppPreferences): AppPreferences | undefined {
  if (preferences?.defaultRestSeconds === undefined || preferences.defaultRestSeconds <= MAX_DEFAULT_REST_SECONDS) return preferences
  return { ...preferences, defaultRestSeconds: MAX_DEFAULT_REST_SECONDS }
}

const compareOrder = (a: { order: number }, b: { order: number }) => a.order - b.order

function completionSortTime(workout: Workout): number {
  const completed = Date.parse(workout.completedAt ?? '')
  return Number.isFinite(completed) ? completed : Date.parse(workout.startedAt)
}

function newestCompletionFirst(a: Workout, b: Workout): number {
  return (completionSortTime(b) - completionSortTime(a)) || (Date.parse(b.startedAt) - Date.parse(a.startedAt))
}

export class WorkoutRepository {
  private readonly databaseName?: string
  private readonly templates: TemplateRepository

  constructor(databaseName?: string) {
    this.databaseName = databaseName
    this.templates = new TemplateRepository(databaseName)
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
      ...(preferences ?? { id: 'app', loadUnit: 'kg' }),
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

  async listCompletedWorkoutSummaries(): Promise<WorkoutSummary[]> {
    const tx = (await this.database()).transaction(historyStores)
    const [workouts, entries, sets] = await Promise.all([
      tx.objectStore('workouts').getAll(),
      tx.objectStore('workoutExercises').getAll(),
      tx.objectStore('sets').getAll(),
      tx.done,
    ])
    const entriesByWorkout = new Map<string, WorkoutExercise[]>()
    for (const entry of entries) {
      const existing = entriesByWorkout.get(entry.workoutId)
      if (existing) existing.push(entry)
      else entriesByWorkout.set(entry.workoutId, [entry])
    }
    const setCounts = new Map<string, number>()
    for (const { workoutExerciseId, completedAt } of sets) {
      if (completedAt === undefined) continue
      setCounts.set(workoutExerciseId, (setCounts.get(workoutExerciseId) ?? 0) + 1)
    }
    return workouts.filter((workout) => workout.completedAt !== undefined).sort(newestCompletionFirst).map((workout) => {
      const orderedEntries = (entriesByWorkout.get(workout.id) ?? []).sort(compareOrder)
      const elapsed = Date.parse(workout.completedAt!) - Date.parse(workout.startedAt)
      return {
        workout,
        exerciseNames: orderedEntries.map((entry) => entry.exerciseNameSnapshot),
        exerciseCount: orderedEntries.length,
        setCount: orderedEntries.reduce((count, entry) => count + (setCounts.get(entry.id) ?? 0), 0),
        durationSeconds: Number.isFinite(elapsed) && elapsed >= 0 ? Math.floor(elapsed / 1000) : undefined,
      }
    })
  }

  async getWorkoutDetail(id: string): Promise<WorkoutDetail | undefined> {
    const tx = (await this.database()).transaction(historyStores)
    const workout = await tx.objectStore('workouts').get(id)
    if (!workout) {
      await tx.done
      return undefined
    }
    const entries = await tx.objectStore('workoutExercises').index('by-workout').getAll(id)
    const setsIndex = tx.objectStore('sets').index('by-workout-exercise')
    const [exercises] = await Promise.all([
      Promise.all(entries.sort(compareOrder).map(async (entry) => ({
        entry, sets: (await setsIndex.getAll(entry.id))
          .filter((set) => workout.completedAt === undefined || set.completedAt !== undefined)
          .sort(compareOrder),
      }))),
      tx.done,
    ])
    return { workout, exercises }
  }

  async getExerciseHistory(exerciseId: string): Promise<ExerciseHistorySession[]> {
    const tx = (await this.database()).transaction(historyStores)
    const entries = await tx.objectStore('workoutExercises').index('by-exercise').getAll(exerciseId)
    const workouts = tx.objectStore('workouts')
    const setsIndex = tx.objectStore('sets').index('by-workout-exercise')
    const [sessions] = await Promise.all([
      Promise.all(entries.map(async (entry): Promise<ExerciseHistorySession | undefined> => {
        const workout = await workouts.get(entry.workoutId)
        if (workout?.completedAt === undefined) return undefined
        const sets = (await setsIndex.getAll(entry.id)).filter((set) => set.completedAt !== undefined)
        return { workout, entry, sets: sets.sort(compareOrder) }
      })),
      tx.done,
    ])
    return sessions.filter((session) => session !== undefined).sort((a, b) =>
      newestCompletionFirst(a.workout, b.workout) || compareOrder(a.entry, b.entry))
  }

  async getHomeStats(now = new Date()): Promise<HomeStats> {
    return calculateHomeStats(await (await this.database()).getAll('workouts'), now)
  }

  async exportBackup(): Promise<BackupFile> {
    const tx = (await this.database()).transaction(backupStores)
    const [exercises, workouts, workoutExercises, sets, templates, templateFolders, preferences] = await Promise.all([
      tx.objectStore('exercises').getAll(),
      tx.objectStore('workouts').getAll(),
      tx.objectStore('workoutExercises').getAll(),
      tx.objectStore('sets').getAll(),
      tx.objectStore('templates').getAll(),
      tx.objectStore('templateFolders').getAll(),
      tx.objectStore('preferences').get('app'),
      tx.done,
    ])
    return {
      app: 'strong-at-home', formatVersion: 3, exportedAt: nowIso(),
      data: { exercises, workouts, workoutExercises, sets, templates, templateFolders, ...(preferences && { preferences }) },
    }
  }

  /** Accepts legacy template names up to 200 characters and truncates them to 80 on write. */
  async importBackup(backup: BackupFileInput, mode: ImportMode): Promise<void> {
    if (mode !== 'merge' && mode !== 'replace') throw new Error('Choose merge or replace to import a backup.')
    const { data } = normalizeBackup(backup)
    const tx = (await this.database()).transaction(backupStores, 'readwrite')
    const done = tx.done
    // Observe transaction rejection even if an individual request fails first.
    void done.catch(() => {})
    try {
      const [existingWorkouts, existingEntries, existingSets, existingTemplates, existingFolderIds, existingPreferences] = mode === 'merge'
        ? await Promise.all([
          tx.objectStore('workouts').getAll(),
          tx.objectStore('workoutExercises').getAll(),
          tx.objectStore('sets').getAll(),
          tx.objectStore('templates').getAll(),
          tx.objectStore('templateFolders').getAllKeys(),
          tx.objectStore('preferences').get('app'),
        ])
        : [[], [], [], [], [], undefined] as const
      const workouts = recordsById(existingWorkouts, data.workouts)
      const entries = recordsById(existingEntries, data.workoutExercises, {
        parentKey: 'workoutId', label: 'workout exercise', parentLabel: 'workout',
      })
      const sets = recordsById(existingSets, data.sets, {
        parentKey: 'workoutExerciseId', label: 'set', parentLabel: 'workout exercise',
      })
      const preferences = clampRestPreference(mode === 'merge' ? mergePreferences(existingPreferences, data.preferences) : data.preferences)

      let activeCount = 0
      for (const workout of workouts.values()) {
        if (workout.completedAt === undefined && ++activeCount > 1) {
          throw new Error('Cannot import: only one in-progress workout is allowed.')
        }
      }
      for (const entry of entries.values()) {
        if (!workouts.has(entry.workoutId)) throw new Error(`Workout "${entry.workoutId}" not found for entry "${entry.id}".`)
      }
      for (const set of sets.values()) {
        const entry = entries.get(set.workoutExerciseId)
        if (!entry) throw new Error(`Workout exercise "${set.workoutExerciseId}" not found for set "${set.id}".`)
        if (set.completedAt === undefined && workouts.get(entry.workoutId)?.completedAt !== undefined) {
          throw new Error(`Set "${set.id}" in a completed workout must be marked complete.`)
        }
        assertValid(set, (record) => validateSetEntry(record, entry.measurementModeSnapshot))
      }

      const folderIds = new Set([...existingFolderIds, ...data.templateFolders.map(({ id }) => id)])
      let totalTemplateTargetSets = 0
      for (const template of recordsById(existingTemplates, data.templates).values()) {
        assertTemplateExerciseLimits(template.exercises)
        for (const { targetSets } of template.exercises) {
          totalTemplateTargetSets += targetSets.length
          assertTotalTemplateTargetSets(totalTemplateTargetSets)
        }
        if (template.folderId !== undefined && !folderIds.has(template.folderId)) {
          throw new Error(`Template folder "${template.folderId}" not found for template "${template.id}".`)
        }
      }

      if (mode === 'replace') {
        await Promise.all(backupStores.map(async (name) => tx.objectStore(name).clear()))
      }
      await Promise.all(backupStores.map(async (name) => {
        const store = tx.objectStore(name)
        if (name === 'preferences') {
          if (preferences) await store.put(preferences)
        } else if (name === 'templates') {
          await Promise.all(data.templates.map((template) => store.put({
            ...template,
            name: template.name.length > MAX_TEMPLATE_NAME_LENGTH
              ? template.name.trim().slice(0, MAX_TEMPLATE_NAME_LENGTH)
              : template.name,
          })))
        } else {
          await Promise.all(data[name].map(async (record) => store.put(record)))
        }
      }))
      await done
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

  async getActiveWorkout(): Promise<Workout | undefined> {
    return (await this.listWorkouts()).find((workout) => workout.completedAt === undefined)
  }

  async startOrResumeWorkout(name?: string, now = new Date()): Promise<Workout> {
    const db = await this.database()
    const workouts = await db.getAll('workouts')
    const active = workouts.find((workout) => workout.completedAt === undefined)
    if (active) return active

    const timestamp = now.toISOString()
    const workout: Workout = {
      id: createId(),
      name: name?.trim() || autoWorkoutName(now),
      startedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    assertValid(workout, validateWorkout)
    await db.add('workouts', workout)
    return workout
  }

  getTemplate(id: string): Promise<WorkoutTemplate | undefined> {
    return this.templates.getTemplate(id)
  }

  listTemplates(): Promise<WorkoutTemplate[]> {
    return this.templates.listTemplates()
  }

  listTemplateSummaries(): Promise<TemplateSummary[]> {
    return this.templates.listTemplateSummaries()
  }

  createTemplate(input: TemplateInput): Promise<WorkoutTemplate> {
    return this.templates.createTemplate(input)
  }

  updateTemplate(id: string, input: TemplateInput): Promise<WorkoutTemplate> {
    return this.templates.updateTemplate(id, input)
  }

  duplicateTemplate(id: string): Promise<WorkoutTemplate> {
    return this.templates.duplicateTemplate(id)
  }

  moveTemplateToFolder(templateId: string, folderId: string | undefined): Promise<void> {
    return this.templates.moveTemplateToFolder(templateId, folderId)
  }

  saveTemplate(template: WorkoutTemplate): Promise<void> {
    return this.templates.saveTemplate(template)
  }

  listTemplateFolders(): Promise<TemplateFolder[]> {
    return this.templates.listTemplateFolders()
  }

  /** Duplicate names are allowed; distinguish folders by ID, not by name. */
  createTemplateFolder(name: string): Promise<TemplateFolder> {
    return this.templates.createTemplateFolder(name)
  }

  renameTemplateFolder(id: string, name: string): Promise<TemplateFolder> {
    return this.templates.renameTemplateFolder(id, name)
  }

  deleteTemplateFolder(id: string): Promise<void> {
    return this.templates.deleteTemplateFolder(id)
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

  deleteTemplate(id: string): Promise<void> {
    return this.templates.deleteTemplate(id)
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
      templateId,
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
        if (set.completedAt === undefined) continue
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
    /** Kept for caller compatibility; the repository assigns the next available order. */
    order: number
    notes?: string
    targetSets?: WorkoutExercise['targetSets']
    defaultRestSeconds?: number
  }): Promise<WorkoutExercise> {
    const tx = (await this.database()).transaction(['workouts', 'exercises', 'workoutExercises'], 'readwrite')
    const done = tx.done
    // Read requests can fail before the write awaits transaction completion.
    void done.catch(() => {})
    const entries = tx.objectStore('workoutExercises')
    const [workout, exercise] = await Promise.all([
      tx.objectStore('workouts').get(input.workoutId),
      tx.objectStore('exercises').get(input.exerciseId),
    ])
    if (!workout) throw new Error('Workout not found.')
    if (!exercise || exercise.archived) throw new Error('Choose an active exercise from the catalog.')
    const existing = await entries.index('by-workout').getAll(input.workoutId)
    if (existing.some((entry) => entry.exerciseId === input.exerciseId)) {
      throw new Error('This exercise is already in the workout. Add another set in its existing section.')
    }

    const entry: WorkoutExercise = {
      id: createId(),
      workoutId: input.workoutId,
      exerciseId: input.exerciseId,
      order: existing.reduce((max, entry) => Math.max(max, entry.order), -1) + 1,
      notes: input.notes,
      exerciseNameSnapshot: exercise.name,
      measurementModeSnapshot: exercise.measurementMode,
      targetSets: input.targetSets,
      defaultRestSeconds: input.defaultRestSeconds,
    }
    assertValid(entry, validateWorkoutExercise)
    await Promise.all([entries.put(entry), done])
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
    return (await db.getAllFromIndex('sets', 'by-workout-exercise', workoutExerciseId)).sort((a, b) => a.order - b.order)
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

  async getPreferences(): Promise<AppPreferences> {
    const db = await this.database()
    return (await db.get('preferences', 'app')) ?? { id: 'app', loadUnit: 'kg' }
  }

  async saveLoadUnit(loadUnit: LoadUnit): Promise<void> {
    const preferences = await this.getPreferences()
    await (await this.database()).put('preferences', { ...preferences, loadUnit })
  }

  async saveDefaultRestSeconds(defaultRestSeconds: number): Promise<void> {
    if (!Number.isSafeInteger(defaultRestSeconds) || defaultRestSeconds < 0 || defaultRestSeconds > MAX_DEFAULT_REST_SECONDS) {
      throw new Error(`Default rest must be a whole number of seconds from 0 to ${MAX_DEFAULT_REST_SECONDS}.`)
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
      return (await this.listSets(entry.id)).filter((set) => set.completedAt !== undefined)
    }))
    return completedEntries.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  }
}

export const workoutRepository = new WorkoutRepository()
