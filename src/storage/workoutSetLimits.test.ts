import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { BackupFile, Exercise, SetEntry, WorkoutExercise } from '../domain/types'
import { MAX_SETS_PER_WORKOUT, MAX_SETS_PER_WORKOUT_EXERCISE } from '../domain/validation'
import { closeWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

// The exported limits are also used by the UI.
const perExercise = MAX_SETS_PER_WORKOUT_EXERCISE
const perWorkout = MAX_SETS_PER_WORKOUT
const timestamp = '2026-10-26T12:00:00.000Z'
const dates = { createdAt: timestamp, updatedAt: timestamp }
let databaseName: string
let repository: WorkoutRepository

beforeEach(() => {
  databaseName = `workout-set-limits-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
})

afterEach(async () => {
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

function snapshot(counts: number[], completedAt?: string): BackupFile {
  const exercises: Exercise[] = counts.map((_, i) => ({
    ...dates, id: `exercise-${i}`, name: `Exercise ${i}`, measurementMode: 'reps', archived: false,
  }))
  const workoutExercises: WorkoutExercise[] = exercises.map((exercise, i) => ({
    id: `entry-${i}`, workoutId: 'workout', exerciseId: exercise.id, order: i,
    exerciseNameSnapshot: exercise.name, measurementModeSnapshot: exercise.measurementMode,
  }))
  const sets: SetEntry[] = workoutExercises.flatMap((entry, i) => Array.from({ length: counts[i] }, (_, order) => ({
    ...dates, id: `${entry.id}-${order}`, workoutExerciseId: entry.id, order, reps: 5, completedAt,
  })))
  return { app: 'strong-at-home', formatVersion: 3, exportedAt: timestamp, data: {
    exercises, workouts: [{ ...dates, id: 'workout', startedAt: timestamp, completedAt }], workoutExercises, sets,
    templates: [], templateFolders: [],
  } }
}

const fullGroups = Array.from({ length: perWorkout / perExercise }, () => perExercise)

it('serializes planned and logged adds competing for the last exercise slot', async () => {
  await repository.importBackup(snapshot([perExercise - 1]), 'replace')
  const results = await Promise.allSettled([
    repository.addPlannedSet('entry-0'),
    new WorkoutRepository(databaseName).saveSet({ workoutExerciseId: 'entry-0', order: perExercise - 1, reps: 5 }),
  ])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({
    reason: { message: `An exercise can have at most ${perExercise} sets.` },
  })
  expect(await repository.listSets('entry-0')).toHaveLength(perExercise)
})

it('rejects both direct add paths when the workout is full but the exercise is empty', async () => {
  await repository.importBackup(snapshot([...fullGroups, 0]), 'replace')
  const id = `entry-${fullGroups.length}`
  const message = `A workout can have at most ${perWorkout} sets.`
  await expect(repository.addPlannedSet(id)).rejects.toThrow(message)
  await expect(repository.saveSet({ workoutExerciseId: id, order: 0, reps: 5 })).rejects.toThrow(message)
  expect(await repository.listSets(id)).toEqual([])
})

it('truncates a newly added exercise seeded from longer completed history', async () => {
  await repository.importBackup(snapshot([perExercise + 1], timestamp), 'replace')
  const active = await repository.startOrResumeWorkout()
  const entry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: 'exercise-0', order: 0, seedPlannedSets: true })
  expect(await repository.listSets(entry.id)).toHaveLength(perExercise)
})

it('seeds no rows when adding an exercise to a full workout', async () => {
  const backup = snapshot(fullGroups)
  backup.data.exercises.push({ ...backup.data.exercises[0], id: 'extra' })
  await repository.importBackup(backup, 'replace')
  const entry = await repository.addExerciseToWorkout({ workoutId: 'workout', exerciseId: 'extra', order: 0, seedPlannedSets: true })
  expect(await repository.listSets(entry.id)).toEqual([])
})

it('truncates template seeding in exercise order at the workout cap', async () => {
  const { data } = snapshot([perExercise - 1, ...fullGroups, 1])
  data.templates.push({ ...dates, id: 'template', name: 'Long template', exercises: data.workoutExercises.map((entry, i) => ({
    ...entry, targetSets: Array.from({ length: i === 0 ? perExercise - 1 : perExercise }, () => ({ reps: 5 })),
  })) })
  await repository.importBackup({ app: 'strong-at-home', formatVersion: 3, exportedAt: timestamp,
    data: { ...data, workouts: [], workoutExercises: [], sets: [] } }, 'replace')
  const active = await repository.startWorkoutFromTemplate('template', undefined, { seedPlannedSets: true })
  const { data: saved } = await repository.exportBackup()
  const entries = saved.workoutExercises.filter((entry) => entry.workoutId === active.id).sort((a, b) => a.order - b.order)
  expect(entries.map(({ id }) => saved.sets.filter((set) => set.workoutExerciseId === id).length))
    .toEqual([perExercise - 1, ...fullGroups.slice(1), 1, 0])
})

it.each([
  { counts: [perExercise + 1], message: `An exercise can have at most ${perExercise} sets.` },
  { counts: [...fullGroups, 1], message: `A workout can have at most ${perWorkout} sets.` },
])('rejects oversized in-progress imports without affecting completed history: $message', async ({ counts, message }) => {
  await repository.importBackup(snapshot(counts, timestamp), 'replace')
  const before = (await repository.exportBackup()).data
  await expect(repository.importBackup(snapshot(counts), 'replace')).rejects.toThrow(message)
  expect((await repository.exportBackup()).data).toEqual(before)
})

it('checks the final active row count when merging a partial backup', async () => {
  const backup = snapshot([perExercise])
  await repository.importBackup(backup, 'replace')
  const extraSet = { ...backup.data.sets[0], id: 'extra-set', order: perExercise }
  await expect(repository.importBackup({ ...backup, data: {
    ...backup.data, workouts: [], workoutExercises: [], sets: [extraSet],
  } }, 'merge')).rejects.toThrow(`An exercise can have at most ${perExercise} sets.`)
  expect(await repository.listSets('entry-0')).toHaveLength(perExercise)
})
