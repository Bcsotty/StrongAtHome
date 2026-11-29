import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'
import type { Exercise, Workout } from '../domain/types'

let databaseName: string
let repository: WorkoutRepository
const timestamp = '2026-10-26T12:00:00.000Z'

const exercise: Exercise = {
  id: 'exercise-1',
  name: 'Assisted pull-up',
  measurementMode: 'reps-load',
  archived: false,
  createdAt: timestamp,
  updatedAt: timestamp,
}

const workout: Workout = {
  id: 'workout-1',
  name: 'Test session',
  startedAt: timestamp,
  createdAt: timestamp,
  updatedAt: timestamp,
}

beforeEach(() => {
  databaseName = `repository-test-${crypto.randomUUID()}`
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

describe('WorkoutRepository', () => {
  it('persists exercises and workout records across database connections', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    await closeWorkoutDatabase(databaseName)

    expect(await repository.getExercise(exercise.id)).toEqual(exercise)
    expect(await repository.getWorkout(workout.id)).toEqual(workout)
  })

  it('snapshots exercise details and persists ordered signed-load sets', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })

    await repository.saveExercise({ ...exercise, name: 'Renamed pull-up', measurementMode: 'reps', updatedAt: timestamp })
    const entry = await repository.saveSet({
      workoutExerciseId: workoutExercise.id,
      order: 0,
      reps: 6,
      loadAdjustmentKg: -9.0718474,
    })

    expect(workoutExercise.exerciseNameSnapshot).toBe('Assisted pull-up')
    expect(workoutExercise.measurementModeSnapshot).toBe('reps-load')
    expect(await repository.listSets(workoutExercise.id)).toEqual([entry])
    await expect(repository.deleteExercise(exercise.id)).rejects.toThrow(/archive it instead/i)
  })

  it('rejects invalid sets using the recorded measurement mode', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })

    await expect(repository.saveSet({
      workoutExerciseId: workoutExercise.id,
      order: 0,
      durationSeconds: 30,
    })).rejects.toThrow(/rep count/i)
  })

  it('cascades workout deletion to child exercises and sets', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })
    const set = await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 0, reps: 5 })

    await repository.deleteWorkout(workout.id)

    expect(await repository.getWorkout(workout.id)).toBeUndefined()
    expect(await repository.listWorkoutExercises(workout.id)).toEqual([])
    expect(await repository.listSets(workoutExercise.id)).toEqual([])
    expect(set.id).toBeTruthy()
  })

  it('updates legacy starter categories while preserving user-edited categories', async () => {
    const oldStarter: Exercise = {
      id: 'starter-bodyweight-squat',
      name: 'Bodyweight squat',
      measurementMode: 'reps',
      category: 'Legs',
      equipment: 'Bodyweight',
      archived: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    const customizedStarter: Exercise = {
      ...oldStarter,
      id: 'starter-pull-up',
      name: 'Pull-up',
      category: 'Chest',
    }
    await repository.saveExercise(oldStarter)
    await repository.saveExercise(customizedStarter)

    await repository.ensureStarterExercises()

    expect((await repository.getExercise(oldStarter.id))?.category).toBe('Quads')
    expect((await repository.getExercise(customizedStarter.id))?.category).toBe('Chest')
    expect((await repository.getExercise(oldStarter.id))?.name).toBe('Bodyweight squat')
  })

  it('returns the most recent set only from a completed workout', async () => {
    await repository.saveExercise(exercise)
    const active = await repository.startOrResumeWorkout('Current')
    const activeEntry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: exercise.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 0, reps: 12, loadAdjustmentKg: 20 })
    expect(await repository.getRecentSetForExercise(exercise.id)).toBeUndefined()

    await repository.completeWorkout(active.id)
    const recent = await repository.getRecentSetForExercise(exercise.id)
    expect(recent?.reps).toBe(12)
    expect(recent?.loadAdjustmentKg).toBe(20)
  })

  it('resumes one active workout instead of creating duplicates', async () => {
    const started = await repository.startOrResumeWorkout('Today')
    const resumed = await repository.startOrResumeWorkout('Ignored duplicate name')

    expect(resumed.id).toBe(started.id)
    expect(resumed.name).toBe('Today')
    expect(await repository.listWorkouts()).toHaveLength(1)
  })

  it('persists workout exercise reordering and rejects incomplete order lists', async () => {
    await repository.saveExercise(exercise)
    const secondExercise = { ...exercise, id: 'exercise-2', name: 'Push-up', measurementMode: 'reps' as const }
    await repository.saveExercise(secondExercise)
    await repository.saveWorkout(workout)
    const first = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const second = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: secondExercise.id, order: 1 })

    await expect(repository.reorderWorkoutExercises(workout.id, [second.id, first.id])).resolves.toMatchObject([
      { id: second.id, order: 0 },
      { id: first.id, order: 1 },
    ])
    expect(await repository.listWorkoutExercises(workout.id)).toMatchObject([
      { id: second.id, order: 0 },
      { id: first.id, order: 1 },
    ])
    await expect(repository.reorderWorkoutExercises(workout.id, [first.id])).rejects.toThrow(/does not match/i)
  })

  it('prevents adding the same exercise to a workout twice', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })

    await expect(repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 1 }))
      .rejects.toThrow(/already in the workout.*add another set/i)
    expect(await repository.listWorkoutExercises(workout.id)).toHaveLength(1)
  })

  it('saves a workout as a repeatable template and starts a fresh session from it', async () => {
    await repository.saveExercise(exercise)
    const source = await repository.startOrResumeWorkout('Strength A')
    const entry = await repository.addExerciseToWorkout({
      workoutId: source.id,
      exerciseId: exercise.id,
      order: 0,
      defaultRestSeconds: 90,
    })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 12, loadAdjustmentKg: 20, restSecondsAfter: 90 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 12, loadAdjustmentKg: 20, restSecondsAfter: 150 })
    await repository.completeWorkout(source.id)

    const template = await repository.createTemplateFromWorkout(source.id, 'Strength A Template')
    expect(template.exercises[0].targetSets).toEqual([
      { reps: 12, durationSeconds: undefined, loadAdjustmentKg: 20, restSecondsAfter: 90 },
      { reps: 12, durationSeconds: undefined, loadAdjustmentKg: 20, restSecondsAfter: 150 },
    ])
    expect(template.exercises[0].defaultRestSeconds).toBe(90)

    const nextWorkout = await repository.startWorkoutFromTemplate(template.id)
    expect(nextWorkout.name).toBe('Strength A Template')
    const plannedExercise = (await repository.listWorkoutExercises(nextWorkout.id))[0]
    expect(plannedExercise.targetSets).toEqual(template.exercises[0].targetSets)
    expect(plannedExercise.defaultRestSeconds).toBe(90)
    expect(await repository.listSets(plannedExercise.id)).toEqual([])

    await repository.deleteTemplate(template.id)
    expect(await repository.listTemplates()).toEqual([])
  })

  it('reports highest reps, longest duration and load only from completed workout sets', async () => {
    await repository.saveExercise(exercise)
    const active = await repository.startOrResumeWorkout()
    const activeEntry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: exercise.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 0, reps: 20, loadAdjustmentKg: 40 })
    expect(await repository.getExercisePersonalBests(exercise.id)).toEqual({})

    await repository.completeWorkout(active.id)
    const completed = await repository.getExercisePersonalBests(exercise.id)
    expect(completed.maxReps).toBe(20)
    expect(completed.greatestLoadAdjustmentKg).toBe(40)
  })

  it('counts completed time-based sets and persists the preferred default rest', async () => {
    const timed: Exercise = { ...exercise, id: 'plank-1', name: 'Plank', measurementMode: 'time' }
    await repository.saveExercise(timed)
    await repository.saveDefaultRestSeconds(90)
    expect((await repository.getPreferences()).defaultRestSeconds).toBe(90)

    const session = await repository.startOrResumeWorkout()
    const workoutExercise = await repository.addExerciseToWorkout({ workoutId: session.id, exerciseId: timed.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 0, durationSeconds: 45 })
    await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 1, durationSeconds: 60 })
    await repository.completeWorkout(session.id)

    expect(await repository.getExercisePersonalBests(timed.id)).toMatchObject({
      completedSetCount: 2,
      totalDurationSeconds: 105,
      longestDurationSeconds: 60,
    })
  })
})
