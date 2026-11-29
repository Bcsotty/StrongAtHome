import 'fake-indexeddb/auto'
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfirmOptions } from './ConfirmDialog'
import type { Exercise, Workout } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { useFinishWorkout } from './useFinishWorkout'

const timestamp = '2026-10-26T12:00:00.000Z'
const workout: Workout = { id: 'workout', startedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }
const press: Exercise = { id: 'press', name: 'Press', measurementMode: 'reps-load', archived: false, createdAt: timestamp, updatedAt: timestamp }
const row: Exercise = { ...press, id: 'row', name: 'Row' }

let databaseName = ''
let repository: WorkoutRepository

beforeEach(async () => {
  databaseName = `finish-workout-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  await repository.saveExercise(press)
  await repository.saveExercise(row)
  await repository.saveWorkout(workout)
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
  vi.restoreAllMocks()
})

function setup(answer = true) {
  const confirm = vi.fn<(options: ConfirmOptions) => Promise<boolean>>(() => Promise.resolve(answer))
  const { result } = renderHook(() => useFinishWorkout({ repository, confirm }))
  return { confirm, finish: result.current.finish, cancelWorkout: result.current.cancelWorkout }
}

/** Adds one exercise with `checked` completed sets and `planned` unchecked sets. */
async function addSets(exerciseId: string, order: number, checked: number, planned: number) {
  const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId, order })
  for (let index = 0; index < checked; index++) await repository.saveSet({ workoutExerciseId: entry.id, order: index, reps: 5 })
  for (let index = 0; index < planned; index++) await repository.addPlannedSet(entry.id, { reps: 8 })
  return entry
}

describe('finish', () => {
  it('returns blocked with the reason and touches nothing', async () => {
    await addSets('press', 0, 1, 0)
    const { confirm, finish } = setup()

    expect(await finish(workout, { blockedReason: 'Stop the timer first.' })).toEqual({ kind: 'blocked', message: 'Stop the timer first.' })
    expect(confirm).not.toHaveBeenCalled()
    expect((await repository.getWorkout(workout.id))?.completedAt).toBeUndefined()
  })

  it('finishes after a plain confirm when every set is checked', async () => {
    await addSets('press', 0, 2, 0)
    const { confirm, finish } = setup()

    const outcome = await finish(workout, {})

    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledWith({ title: 'Finish this workout?', message: 'Your workout will be saved to this device and marked as complete.', confirmLabel: 'Finish workout' })
    expect(outcome).toMatchObject({ kind: 'finished', discardedSetCount: 0, removedExerciseCount: 0 })
    expect((await repository.getWorkout(workout.id))?.completedAt).toEqual(expect.any(String))
  })

  it.each([
    [1, 'Finish with 1 incomplete set?'],
    [3, 'Finish with 3 incomplete sets?'],
  ])('asks to discard %i unchecked set(s), then finishes without forcing input', async (planned, title) => {
    const entry = await addSets('press', 0, 1, planned)
    await addSets('row', 1, 0, 0)
    const { confirm, finish } = setup()

    const outcome = await finish(workout, {})

    expect(confirm).toHaveBeenCalledWith({
      title,
      message: 'Unchecked sets will be discarded. Exercises with no completed sets are removed.',
      confirmLabel: 'Discard and finish',
    })
    expect(outcome).toMatchObject({ kind: 'finished', discardedSetCount: planned, removedExerciseCount: 1 })
    expect(await repository.listSets(entry.id)).toHaveLength(1)
    expect(await repository.listWorkoutExercises(workout.id)).toHaveLength(1)
  })

  it('returns cancelled and changes nothing when the user declines to finish', async () => {
    const entry = await addSets('press', 0, 1, 2)
    const { finish } = setup(false)

    expect(await finish(workout, {})).toEqual({ kind: 'cancelled' })
    expect(await repository.listSets(entry.id)).toHaveLength(3)
    expect((await repository.getWorkout(workout.id))?.completedAt).toBeUndefined()
  })

  it('offers to discard the whole workout when no set is checked, and deletes it on yes', async () => {
    await addSets('press', 0, 0, 2)
    const { confirm, finish } = setup()

    expect(await finish(workout, {})).toEqual({ kind: 'discarded' })
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledWith({
      title: 'No completed sets',
      message: 'None of this workout\'s sets are checked off. Discard the whole workout?',
      confirmLabel: 'Discard workout',
      destructive: true,
    })
    expect(await repository.getWorkout(workout.id)).toBeUndefined()
  })

  it('keeps the workout when the user declines to discard it', async () => {
    const entry = await addSets('press', 0, 0, 1)
    const { finish } = setup(false)

    expect(await finish(workout, {})).toEqual({ kind: 'cancelled' })
    expect(await repository.getWorkout(workout.id)).toBeDefined()
    expect(await repository.listSets(entry.id)).toHaveLength(1)
  })

  it('treats a workout with no exercises as having nothing completed', async () => {
    const { confirm, finish } = setup()

    expect(await finish(workout, {})).toEqual({ kind: 'discarded' })
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'No completed sets' }))
  })

  it('falls back to the discard confirm when the last checked set disappears mid-finish', async () => {
    const entry = await addSets('press', 0, 1, 0)
    const [checked] = await repository.listSets(entry.id)
    const confirm = vi.fn(async (options: ConfirmOptions) => {
      // The user unchecks the only set while the finish dialog is open.
      if (options.title === 'Finish this workout?') await repository.updateSet({ ...checked, completedAt: undefined })
      return true
    })
    const { result } = renderHook(() => useFinishWorkout({ repository, confirm }))

    expect(await result.current.finish(workout, {})).toEqual({ kind: 'discarded' })
    expect(confirm.mock.calls.map(([options]) => options.title)).toEqual(['Finish this workout?', 'No completed sets'])
    expect(await repository.getWorkout(workout.id)).toBeUndefined()
  })

  it('rethrows unexpected repository errors', async () => {
    await addSets('press', 0, 1, 0)
    vi.spyOn(repository, 'finishWorkout').mockRejectedValue(new Error('disk full'))
    const { finish } = setup()

    await expect(finish(workout, {})).rejects.toThrow('disk full')
  })
})

describe('cancelWorkout', () => {
  it('deletes the workout after a destructive confirm', async () => {
    await addSets('press', 0, 1, 1)
    const { confirm, cancelWorkout } = setup()

    expect(await cancelWorkout(workout)).toBe(true)
    expect(confirm).toHaveBeenCalledWith({ title: 'Cancel this workout?', message: 'All sets in this workout will be deleted.', confirmLabel: 'Cancel workout', destructive: true })
    expect(await repository.getWorkout(workout.id)).toBeUndefined()
  })

  it('keeps the workout when the user backs out', async () => {
    await addSets('press', 0, 1, 0)
    const { cancelWorkout } = setup(false)

    expect(await cancelWorkout(workout)).toBe(false)
    expect(await repository.getWorkout(workout.id)).toBeDefined()
  })
})
