import { createId, nowIso } from '../domain/ids'
import type { Workout, WorkoutExercise } from '../domain/types'
import { assertValid, MAX_SETS_PER_WORKOUT, validateWorkout, validateWorkoutExercise } from '../domain/validation'
import type { openWorkoutDatabase } from './database'
import { buildSeededSets } from './setRepository'
import { readPreviousSets } from './workoutHistory'
import { countWorkoutSets } from './workoutSetLimits'

type Database = Awaited<ReturnType<typeof openWorkoutDatabase>>

export interface AddExerciseToWorkoutInput {
  workoutId: string
  exerciseId: string
  /** Kept for caller compatibility; the repository assigns the next available order. */
  order: number
  notes?: string
  targetSets?: WorkoutExercise['targetSets']
  defaultRestSeconds?: number
  seedPlannedSets?: boolean
}

export interface StartWorkoutFromTemplateOptions {
  seedPlannedSets?: boolean
}

export async function addExerciseToWorkout(db: Database, input: AddExerciseToWorkoutInput): Promise<WorkoutExercise> {
  const tx = db.transaction(input.seedPlannedSets
    ? ['workouts', 'exercises', 'workoutExercises', 'sets', 'preferences']
    : ['workouts', 'exercises', 'workoutExercises'], 'readwrite')
  const done = tx.done
  void done.catch(() => {})
  const entries = tx.objectStore('workoutExercises')
  const [workout, exercise] = await Promise.all([
    tx.objectStore('workouts').get(input.workoutId),
    tx.objectStore('exercises').get(input.exerciseId),
  ])
  if (!workout) throw new Error('Workout not found.')
  if (input.seedPlannedSets && workout.completedAt !== undefined) throw new Error('This workout is already completed.')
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
  if (!input.seedPlannedSets) {
    await Promise.all([entries.put(entry), done])
    return entry
  }

  const remaining = MAX_SETS_PER_WORKOUT - await countWorkoutSets(tx, workout.id, existing.map(({ id }) => id))
  const sets = tx.objectStore('sets')
  if (remaining <= 0) {
    await Promise.all([entries.add(entry), done])
    return entry
  }
  const [previous, preferences] = await Promise.all([
    readPreviousSets(tx, [entry.exerciseId], { excludeWorkoutId: workout.id }),
    tx.objectStore('preferences').get('app'),
  ])
  const planned = buildSeededSets(entry, previous[entry.exerciseId], preferences?.defaultRestSeconds, nowIso(), remaining)
  await Promise.all([entries.add(entry), ...planned.map((set) => sets.add(set)), done])
  return entry
}

export async function startWorkoutFromTemplate(
  db: Database, templateId: string, workoutName?: string, options?: StartWorkoutFromTemplateOptions,
): Promise<Workout> {
  const tx = db.transaction(options?.seedPlannedSets
    ? ['templates', 'workouts', 'workoutExercises', 'sets', 'preferences']
    : ['templates', 'workouts', 'workoutExercises', 'preferences'], 'readwrite')
  const done = tx.done
  void done.catch(() => {})
  const [template, workouts, preferences] = await Promise.all([
    tx.objectStore('templates').get(templateId),
    tx.objectStore('workouts').getAll(),
    tx.objectStore('preferences').get('app'),
  ])
  if (!template) {
    await done
    throw new Error('Template not found.')
  }
  const active = workouts.find((workout) => workout.completedAt === undefined)
  if (active) {
    await done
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
    defaultRestSeconds: exercise.defaultRestSeconds ?? preferences?.defaultRestSeconds ?? 90,
  }))
  workoutExercises.forEach((entry) => assertValid(entry, validateWorkoutExercise))
  const entries = tx.objectStore('workoutExercises')
  if (!options?.seedPlannedSets) {
    await Promise.all([tx.objectStore('workouts').add(workout), ...workoutExercises.map((entry) => entries.add(entry)), done])
    return workout
  }

  const previous = await readPreviousSets(tx, workoutExercises.map((entry) => entry.exerciseId), { excludeWorkoutId: workout.id })
  let remaining = MAX_SETS_PER_WORKOUT
  const planned = workoutExercises.flatMap((entry) => {
    const rows = buildSeededSets(entry, previous[entry.exerciseId], preferences?.defaultRestSeconds, timestamp, remaining, entry.targetSets)
    remaining -= rows.length
    return rows
  })
  const sets = tx.objectStore('sets')
  await Promise.all([
    tx.objectStore('workouts').add(workout),
    ...workoutExercises.map((entry) => entries.add(entry)),
    ...planned.map((set) => sets.add(set)),
    done,
  ])
  return workout
}
