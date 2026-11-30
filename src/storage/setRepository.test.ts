import 'fake-indexeddb/auto'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Exercise, Workout } from '../domain/types'
import { DomainValidationError } from '../domain/validation'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { NoCompletedSetsError, WorkoutRepository } from './repository'
import { SetRepository } from './setRepository'

const timestamp = '2026-10-26T12:00:00.000Z'
const workout: Workout = { id: 'workout', startedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }
const exercise: Exercise = {
  id: 'press', name: 'Press', measurementMode: 'reps-load', archived: false, createdAt: timestamp, updatedAt: timestamp,
}
let databaseName: string
let repository: WorkoutRepository

beforeEach(() => {
  databaseName = `set-repository-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
})

afterEach(async () => {
  cleanup()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

async function addExercise(workoutId = workout.id, exerciseId = exercise.id) {
  return repository.addExerciseToWorkout({ workoutId, exerciseId, order: 0 })
}

const date = (day: number) => new Date(Date.UTC(2026, 9, day)).toISOString()

async function saveSession(id: string, day: number) {
  await repository.saveWorkout({ ...workout, id, startedAt: date(day) })
  return addExercise(id)
}

async function closeSession(id: string, day: number) {
  const session = await repository.getWorkout(id)
  if (!session) throw new Error('Test workout not found.')
  await repository.saveWorkout({ ...session, completedAt: date(day) })
}

it('does not expose the retired recent-set lookup on either repository', () => {
  const retiredMethod = 'getRecentSetForExercise'
  expect(repository).not.toHaveProperty(retiredMethod)
  expect(new SetRepository(databaseName)).not.toHaveProperty(retiredMethod)
})

it('shares persisted sets between the standalone set repository and the workout facade', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const sets = new SetRepository(databaseName)

  const logged = await sets.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
  expect(await repository.listSets(entry.id)).toEqual([logged])
  await repository.updateSet({ ...logged, completedAt: undefined })
  expect((await sets.listSets(entry.id))[0].completedAt).toBeUndefined()
})

it('does not resurrect a set edited by a stale tab after another tab removes it', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
  const otherTab = new WorkoutRepository(databaseName)
  await otherTab.deleteSetAndRenumber(set.id)
  const message = 'This set was removed. Reload the workout.'
  await expect(repository.updateSet({ ...set, reps: 6 })).rejects.toThrow(message)
  await expect(repository.setSetCompletion(set.id, true)).rejects.toThrow(message)
  await expect(repository.deleteSetAndRenumber(set.id)).rejects.toThrow(message)
  expect(await repository.listSets(entry.id)).toEqual([])
})

it('rejects new rows queued behind another tab finishing the workout', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const draft = { workoutExerciseId: entry.id, order: 0, reps: 5 }
  const set = await repository.saveSet(draft)
  const finished = new WorkoutRepository(databaseName).finishWorkout(workout.id)
  const logged = repository.saveSet({ ...draft, order: 1 })
  const planned = repository.addPlannedSet(entry.id)
  await Promise.all([
    finished,
    expect(logged).rejects.toThrow('This workout is already completed.'),
    expect(planned).rejects.toThrow('This workout is already completed.'),
  ])
  expect(await repository.listSets(entry.id)).toEqual([set])
})

it('preserves completion when history edits omit it and still allows deletion and renumbering', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const first = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
  const second = await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 5 })
  const { completedAt, ...edit } = second
  await repository.finishWorkout(workout.id)
  await repository.updateSet({ ...edit, reps: 8 })
  await expect(repository.setSetCompletion(second.id, false)).rejects.toThrow('This workout is already completed.')
  expect(await repository.setSetCompletion(second.id, true, { reps: 9 })).toMatchObject({ completedAt, reps: 9 })
  expect(await repository.deleteSetAndRenumber(first.id)).toMatchObject([{ id: second.id, order: 0, reps: 9, completedAt }])
})

it('leaves an already-planned historical sibling unchanged if deletion would renumber it', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const logged = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
  const planned = await repository.addPlannedSet(entry.id, { reps: 5 })
  // Model older data that was completed without pruning planned rows.
  await (await openWorkoutDatabase(databaseName)).put('workouts', { ...workout, completedAt: timestamp })
  await expect(repository.deleteSetAndRenumber(logged.id)).rejects.toThrow('This workout is already completed.')
  await expect(repository.updateSet({ ...planned, reps: 6 })).rejects.toThrow('This workout is already completed.')
  expect(await repository.listSets(entry.id)).toEqual([logged, planned])
})

it('returns ordered, checked sets from the latest qualifying workout by completion time', async () => {
  await repository.saveExercise(exercise)
  const earlier = await saveSession('earlier-completion', 3)
  const expected = await saveSession('latest-qualifying', 1)
  const plannedOnly = await saveSession('planned-only', 5)
  const active = await saveSession('active', 7)
  const log = (workoutExerciseId: string, order: number, reps: number) => repository.saveSet({ workoutExerciseId, order, reps })
  const fallback = await log(earlier.id, 0, 5)
  const last = await log(expected.id, 3, 8)
  const first = await log(expected.id, 0, 7)
  for (const entry of [expected, plannedOnly]) {
    const set = await log(entry.id, 1, 6)
    await repository.updateSet({ ...set, completedAt: undefined })
  }
  await log(active.id, 0, 10)
  await closeSession(earlier.workoutId, 4)
  await closeSession(expected.workoutId, 5)
  await closeSession(plannedOnly.workoutId, 6)

  expect(await repository.listPreviousSets(exercise.id, { excludeWorkoutId: active.workoutId })).toEqual([first, last])
  expect(await repository.listPreviousSets(exercise.id, { excludeWorkoutId: expected.workoutId })).toEqual([fallback])
  expect(await repository.listPreviousSets('never-used')).toEqual([])
})

it('looks up each requested exercise in the batch using the same history rules', async () => {
  const other = { ...exercise, id: '__proto__', name: 'Row' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(other)
  const old = await saveSession('old', 1)
  const newer = await saveSession('newer', 2)
  const otherEntry = await addExercise(old.workoutId, other.id)
  const entry = await repository.saveSet({ workoutExerciseId: newer.id, order: 0, reps: 9 })
  await repository.saveSet({ workoutExerciseId: old.id, order: 0, reps: 4 })
  const otherSet = await repository.saveSet({ workoutExerciseId: otherEntry.id, order: 0, reps: 6 })

  await closeSession(old.workoutId, 5)
  await closeSession(newer.workoutId, 5)

  expect(await repository.listPreviousSetsForExercises([exercise.id, other.id, 'missing', exercise.id])).toEqual({
    [exercise.id]: [entry], [other.id]: [otherSet], missing: [],
  })
  expect(await repository.listPreviousSetsForExercises([other.id], { excludeWorkoutId: old.workoutId })).toEqual({ [other.id]: [] })
})

it('appends planned sets after the highest order, even for overlapping appends', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const logged = await repository.saveSet({ workoutExerciseId: entry.id, order: 4, reps: 8 })

  const [first, second] = await Promise.all([
    repository.addPlannedSet(entry.id),
    repository.addPlannedSet(entry.id, { reps: 6, loadAdjustmentKg: -5, restSecondsAfter: 0 }),
  ])

  expect(first).toMatchObject({ order: 5, restSecondsAfter: 90 })
  expect(first.completedAt).toBeUndefined()
  expect(second).toMatchObject({ order: 6, reps: 6, loadAdjustmentKg: -5, restSecondsAfter: 0 })
  expect(second.completedAt).toBeUndefined()
  expect(await repository.listSets(entry.id)).toEqual([logged, first, second])
})

it('uses the exercise rest before the preference, including a zero rest', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  await repository.saveDefaultRestSeconds(75)
  const entry = await addExercise()
  expect(await repository.addPlannedSet(entry.id)).toMatchObject({ order: 0, restSecondsAfter: 75 })
  await repository.saveWorkoutExercise({ ...entry, defaultRestSeconds: 0 })
  expect(await repository.addPlannedSet(entry.id)).toMatchObject({ order: 1, restSecondsAfter: 0 })
})

it.each([
  ['reps-load', 'Enter a whole-number rep count greater than zero.', { reps: 8, loadAdjustmentKg: 2 }],
  ['time-load', 'Enter a duration in whole seconds greater than zero.', { durationSeconds: 35, loadAdjustmentKg: 2 }],
] as const)('validates required fields on completion for %s and allows unchecking', async (measurementMode, message, values) => {
  await repository.saveExercise({ ...exercise, measurementMode })
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const planned = await repository.addPlannedSet(entry.id, { restSecondsAfter: 0 })

  const rejected = repository.setSetCompletion(planned.id, true)
  await expect(rejected).rejects.toBeInstanceOf(DomainValidationError)
  await expect(rejected).rejects.toThrow(message)
  expect(await repository.listSets(entry.id)).toEqual([planned])

  const completed = await repository.setSetCompletion(planned.id, true, values)
  expect(completed).toMatchObject({ ...values, id: planned.id, restSecondsAfter: 0, completedAt: completed.updatedAt })
  expect(completed.completedAt).toEqual(expect.any(String))
  const unchecked = await repository.setSetCompletion(planned.id, false, { loadAdjustmentKg: undefined })
  expect(unchecked.completedAt).toBeUndefined()
  expect(unchecked.loadAdjustmentKg).toBeUndefined()
  expect(await repository.listSets(entry.id)).toEqual([unchecked])
})

it('applies only measurement fields when toggling completion', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const planned = await repository.addPlannedSet(entry.id, { restSecondsAfter: 45 })
  const values = { reps: 7, restSecondsAfter: 0, order: 9 }

  const checked = await repository.setSetCompletion(planned.id, true, values)

  expect(checked).toMatchObject({ reps: 7, restSecondsAfter: 45, order: 0 })
})

it('refuses planned-row changes in a completed workout', async () => {
  await repository.saveExercise(exercise)
  const entry = await saveSession('finished', 1)
  const logged = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 8 })
  await closeSession(entry.workoutId, 2)

  await expect(repository.addPlannedSet(entry.id)).rejects.toThrow(/workout.*completed/i)
  await expect(repository.setSetCompletion(logged.id, false)).rejects.toThrow(/workout.*completed/i)
  expect(await repository.listSets(entry.id)).toEqual([logged])
})

it('seeds newly added exercises from checked history, with at least one planned row', async () => {
  const other = { ...exercise, id: 'row', name: 'Row' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(other)
  const previous = await saveSession('previous', 1)
  await repository.saveSet({ workoutExerciseId: previous.id, order: 0, reps: 8, loadAdjustmentKg: 2, restSecondsAfter: 30 })
  await repository.saveSet({ workoutExerciseId: previous.id, order: 2, reps: 6, loadAdjustmentKg: -1 })
  await closeSession(previous.workoutId, 2)
  await repository.saveDefaultRestSeconds(70)
  await repository.saveWorkout(workout)

  const seeded = await repository.addExerciseToWorkout({
    workoutId: workout.id, exerciseId: exercise.id, order: 0, seedPlannedSets: true,
  })
  const blank = await repository.addExerciseToWorkout({
    workoutId: workout.id, exerciseId: other.id, order: 1, seedPlannedSets: true, defaultRestSeconds: 0,
  })
  const seededSets = await repository.listSets(seeded.id)
  const blankSets = await repository.listSets(blank.id)
  expect(seededSets).toMatchObject([
    { order: 0, reps: 8, loadAdjustmentKg: 2, restSecondsAfter: 70 },
    { order: 1, reps: 6, loadAdjustmentKg: -1, restSecondsAfter: 70 },
  ])
  expect(blankSets).toMatchObject([{ order: 0, reps: undefined, restSecondsAfter: 0 }])
  expect([...seededSets, ...blankSets].map((set) => set.completedAt)).toEqual([undefined, undefined, undefined])
})

it('keeps previous compatible values when a catalog exercise changes measurement mode', async () => {
  await repository.saveExercise(exercise)
  const previous = await saveSession('previous', 1)
  await repository.saveSet({ workoutExerciseId: previous.id, order: 0, reps: 8, loadAdjustmentKg: 2 })
  await closeSession(previous.workoutId, 2)
  await repository.saveExercise({ ...exercise, measurementMode: 'time-load' })
  await repository.saveWorkout(workout)
  const seeded = await repository.addExerciseToWorkout({
    workoutId: workout.id, exerciseId: exercise.id, order: 0, seedPlannedSets: true,
  })
  expect(await repository.listSets(seeded.id)).toMatchObject([
    { order: 0, reps: undefined, durationSeconds: undefined, loadAdjustmentKg: 2, restSecondsAfter: 90 },
  ])
})

it('seeds template-length rows with previous values first and template rest overrides', async () => {
  const timed: Exercise = { ...exercise, id: 'plank', name: 'Plank', measurementMode: 'time' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(timed)
  await repository.saveDefaultRestSeconds(75)
  const previous = await saveSession('previous', 1)
  await repository.saveSet({ workoutExerciseId: previous.id, order: 0, reps: 8, restSecondsAfter: 99 })
  await closeSession(previous.workoutId, 2)
  const template = await repository.createTemplate({ name: 'Session', exercises: [
    { exerciseId: exercise.id, defaultRestSeconds: 55, targetSets: [
      { reps: 10, loadAdjustmentKg: 10, restSecondsAfter: 0 }, { reps: 12, loadAdjustmentKg: 11 },
    ] },
    { exerciseId: timed.id, targetSets: [{ durationSeconds: 40 }] },
  ] })

  const session = await repository.startWorkoutFromTemplate(template.id, undefined, { seedPlannedSets: true })
  const [press, plank] = await repository.listWorkoutExercises(session.id)
  const pressSets = await repository.listSets(press.id)
  const plankSets = await repository.listSets(plank.id)
  expect(pressSets).toMatchObject([
    { order: 0, reps: 8, loadAdjustmentKg: undefined, restSecondsAfter: 0 },
    { order: 1, reps: 12, loadAdjustmentKg: 11, restSecondsAfter: 55 },
  ])
  expect(plankSets).toMatchObject([{ order: 0, durationSeconds: 40, restSecondsAfter: 75 }])
  expect([...pressSets, ...plankSets].map((set) => set.completedAt)).toEqual([undefined, undefined, undefined])
  expect(await repository.startWorkoutFromTemplate(template.id, undefined, { seedPlannedSets: true })).toEqual(session)
  expect(await repository.listSets(press.id)).toHaveLength(2)
})

it('seeds one blank row for a template exercise with no targets', async () => {
  await repository.saveExercise(exercise)
  const template = await repository.createTemplate({
    name: 'Session', exercises: [{ exerciseId: exercise.id, targetSets: [{ reps: 5 }] }],
  })
  // Legacy snapshots may contain empty target lists even though the editor requires a target.
  const db = await openWorkoutDatabase(databaseName)
  await db.put('templates', { ...template, exercises: [{ ...template.exercises[0], targetSets: [] }] })
  const session = await repository.startWorkoutFromTemplate(template.id, undefined, { seedPlannedSets: true })
  const [entry] = await repository.listWorkoutExercises(session.id)
  expect(await repository.listSets(entry.id)).toMatchObject([{ order: 0, reps: undefined, restSecondsAfter: 90 }])
})

it('does not seed a template or a manually added exercise unless opted in', async () => {
  const other = { ...exercise, id: 'row', name: 'Row' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(other)
  const template = await repository.createTemplate({
    name: 'Session', exercises: [{ exerciseId: exercise.id, targetSets: [{ reps: 5 }] }],
  })
  const session = await repository.startWorkoutFromTemplate(template.id, undefined, { seedPlannedSets: false })
  const [entry] = await repository.listWorkoutExercises(session.id)
  const added = await addExercise(session.id, other.id)
  expect(await repository.listSets(entry.id)).toEqual([])
  expect(await repository.listSets(added.id)).toEqual([])
})

it('counts planned and completed sets across a workout', async () => {
  const other = { ...exercise, id: 'row', name: 'Row' }
  await repository.saveExercise(exercise)
  await repository.saveExercise(other)
  await repository.saveWorkout(workout)
  expect(await repository.countIncompleteSets(workout.id)).toEqual({ incomplete: 0, completed: 0 })
  const entry = await addExercise()
  const otherEntry = await addExercise(workout.id, other.id)
  await repository.addPlannedSet(entry.id, { reps: 8 })
  await repository.addPlannedSet(otherEntry.id)
  await repository.saveSet({ workoutExerciseId: otherEntry.id, order: 3, reps: 9 })
  const unrelated = await saveSession('unrelated', 1)
  await repository.addPlannedSet(unrelated.id)

  expect(await repository.countIncompleteSets(workout.id)).toEqual({ incomplete: 2, completed: 1 })
})

it('finishes a workout by discarding planned sets, renumbering checked sets, and removing empty exercises', async () => {
  const others = ['row', 'squat', 'curl'].map((id) => ({ ...exercise, id, name: id }))
  for (const item of [exercise, ...others]) await repository.saveExercise(item)
  await repository.saveWorkout(workout)
  const [press, row, squat, curl] = await Promise.all([exercise, ...others].map((item) => addExercise(workout.id, item.id)))
  const first = await repository.saveSet({ workoutExerciseId: press.id, order: 0, reps: 7 })
  await repository.addPlannedSet(press.id, { reps: 5 })
  const last = await repository.saveSet({ workoutExerciseId: press.id, order: 4, reps: 9, restSecondsAfter: 0 })
  const other = await repository.saveSet({ workoutExerciseId: row.id, order: 2, reps: 8 })
  await repository.addPlannedSet(squat.id)
  const unrelated = await saveSession('unrelated', 1)
  const unrelatedSet = await repository.addPlannedSet(unrelated.id)

  const result = await repository.finishWorkout(workout.id)

  expect(result).toMatchObject({ discardedSetCount: 2, removedExerciseCount: 2 })
  expect(result.workout).toMatchObject({ id: workout.id, completedAt: expect.any(String), updatedAt: result.workout.completedAt })
  expect(await repository.getWorkout(workout.id)).toEqual(result.workout)
  expect(await repository.listWorkoutExercises(workout.id)).toEqual([press, row].sort((a, b) => a.order - b.order))
  expect(await repository.listSets(press.id)).toEqual([first, { ...last, order: 1, updatedAt: result.workout.updatedAt }])
  expect(await repository.listSets(row.id)).toEqual([{ ...other, order: 0, updatedAt: result.workout.updatedAt }])
  expect(await repository.listSets(squat.id)).toEqual([])
  expect(await repository.listSets(curl.id)).toEqual([])
  expect(await repository.listSets(unrelated.id)).toEqual([unrelatedSet])
  expect(await repository.countIncompleteSets(workout.id)).toEqual({ incomplete: 0, completed: 3 })
})

it('leaves the workout and every row unchanged when nothing is checked', async () => {
  await repository.saveExercise(exercise)
  await repository.saveWorkout(workout)
  const entry = await addExercise()
  const planned = await repository.addPlannedSet(entry.id, { reps: 8, restSecondsAfter: 0 })

  const finish = repository.finishWorkout(workout.id)
  await expect(finish).rejects.toMatchObject({ name: 'NoCompletedSetsError' })
  await expect(finish).rejects.toBeInstanceOf(NoCompletedSetsError)
  expect(await repository.getWorkout(workout.id)).toEqual(workout)
  expect(await repository.listWorkoutExercises(workout.id)).toEqual([entry])
  expect(await repository.listSets(entry.id)).toEqual([planned])
  expect(await repository.countIncompleteSets(workout.id)).toEqual({ incomplete: 1, completed: 0 })
})
