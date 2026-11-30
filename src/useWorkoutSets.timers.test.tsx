import 'fake-indexeddb/auto'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeActiveRest } from './domain/restTimer'
import { restTimerStorageKey } from './domain/timers'
import type { LoadUnit, Workout, WorkoutExercise } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { useWorkoutSets, type UseWorkoutSetsArgs } from './useWorkoutSets'
import { onWorkoutChanged } from './workoutEvents'

vi.mock('./domain/restTimer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./domain/restTimer')>()
  return { ...actual, computeActiveRest: vi.fn(actual.computeActiveRest) }
})

const BENCH = 'starter-barbell-bench-press'

let databaseName = ''
let repository: WorkoutRepository
let workout: Workout
let bench: WorkoutExercise
let unsubscribe: (() => void) | undefined
const changed = vi.fn()

beforeEach(async () => {
  databaseName = `workout-sets-timers-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  await repository.ensureStarterExercises()
  workout = await repository.startOrResumeWorkout('Today')
  bench = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: BENCH, order: 0, defaultRestSeconds: 60 })
  unsubscribe = onWorkoutChanged(changed)
})

afterEach(async () => {
  unsubscribe?.()
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  localStorage.clear()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

function mount(entries: WorkoutExercise[], overrides: Partial<UseWorkoutSetsArgs> = {}) {
  const initial: UseWorkoutSetsArgs = { repository, workout, entries, unit: 'kg' as LoadUnit, defaultRestSeconds: 90, now: Date.now(), ...overrides }
  return renderHook((props: UseWorkoutSetsArgs) => useWorkoutSets(props), { initialProps: initial })
}
type Hook = ReturnType<typeof mount>

const loaded = async (hook: Hook, count: number) => {
  await waitFor(() => expect(hook.result.current.rowsFor(bench.id)).toHaveLength(count))
  return hook
}
const handlers = (hook: Hook) => hook.result.current.handlersFor(bench)
const deadlineKey = (setId: string) => restTimerStorageKey(setId)

describe('useWorkoutSets change signal', () => {
  it('signals after a set is checked and after it is unchecked', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), 1)
    changed.mockClear()

    act(() => handlers(hook).onToggleComplete(planned.id))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].completed).toBe(true))
    expect(changed).toHaveBeenCalledTimes(1)

    act(() => handlers(hook).onToggleComplete(planned.id))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].completed).toBe(false))
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('signals after a set is added, deleted, or its rest is changed', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), 1)
    changed.mockClear()

    act(() => handlers(hook).onAddSet())
    await loaded(hook, 2)
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))

    act(() => handlers(hook).onRestChange(planned.id, 45))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2))

    act(() => handlers(hook).onDelete(planned.id))
    await loaded(hook, 1)
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(3))
  })

  it('does not signal when the write fails', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), 1)
    vi.spyOn(repository, 'setSetCompletion').mockRejectedValue(new Error('disk full'))
    changed.mockClear()
    act(() => handlers(hook).onToggleComplete(planned.id))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].error).toBe('disk full'))
    expect(changed).not.toHaveBeenCalled()
  })
})

describe('useWorkoutSets rest deadline cleanup', () => {
  it('forgets the saved deadline when a set is unchecked', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    await repository.setSetCompletion(planned.id, true)
    localStorage.setItem(deadlineKey(planned.id), String(Date.now() + 30_000))
    const hook = await loaded(mount([bench]), 1)
    act(() => handlers(hook).onToggleComplete(planned.id))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].completed).toBe(false))
    expect(localStorage.getItem(deadlineKey(planned.id))).toBeNull()
  })

  it('forgets the saved deadline when a set is deleted', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    await repository.setSetCompletion(planned.id, true)
    localStorage.setItem(deadlineKey(planned.id), String(Date.now() + 30_000))
    const hook = await loaded(mount([bench]), 1)
    act(() => handlers(hook).onDelete(planned.id))
    await loaded(hook, 0)
    expect(localStorage.getItem(deadlineKey(planned.id))).toBeNull()
  })

  it('forgets the saved deadline when the set\'s rest is removed, but keeps it when the rest is only changed', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    await repository.setSetCompletion(planned.id, true)
    localStorage.setItem(deadlineKey(planned.id), String(Date.now() + 30_000))
    const hook = await loaded(mount([bench]), 1)

    act(() => handlers(hook).onRestChange(planned.id, 120))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].restSeconds).toBe(120))
    expect(localStorage.getItem(deadlineKey(planned.id))).not.toBeNull()

    act(() => handlers(hook).onRestDelete(planned.id))
    await waitFor(() => expect(hook.result.current.rowsFor(bench.id)[0].hasRest).toBe(false))
    expect(localStorage.getItem(deadlineKey(planned.id))).toBeNull()
  })

  it('keeps the saved deadline of other sets', async () => {
    const first = await repository.addPlannedSet(bench.id, { reps: 5 })
    const second = await repository.addPlannedSet(bench.id, { reps: 5 })
    localStorage.setItem(deadlineKey(second.id), String(Date.now() + 30_000))
    const hook = await loaded(mount([bench]), 2)
    act(() => handlers(hook).onDelete(first.id))
    await loaded(hook, 1)
    expect(localStorage.getItem(deadlineKey(second.id))).not.toBeNull()
  })
})

describe('useWorkoutSets rest calculation cost', () => {
  it('does not recompute the active rest on every clock tick', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    const done = await repository.setSetCompletion(planned.id, true)
    const entries = [bench]
    const start = Date.parse(done.completedAt!) + 1_000
    const hook = await loaded(mount(entries, { now: start }), 1)
    const callsAfterLoad = vi.mocked(computeActiveRest).mock.calls.length

    for (let tick = 1; tick <= 20; tick++) {
      hook.rerender({ repository, workout, entries, unit: 'kg', defaultRestSeconds: 90, now: start + tick * 250 })
      hook.result.current.rowsFor(bench.id)
    }
    expect(vi.mocked(computeActiveRest).mock.calls.length).toBe(callsAfterLoad)
    // The countdown itself still follows the clock: 90 s rest, 6 s elapsed.
    expect(hook.result.current.rowsFor(bench.id)[0].restRemainingSeconds).toBe(84)
  })

  it('ends the countdown when the clock passes the deadline, without recomputing', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    const done = await repository.setSetCompletion(planned.id, true)
    const entries = [bench]
    const completedAt = Date.parse(done.completedAt!)
    const hook = await loaded(mount(entries, { now: completedAt + 1_000 }), 1)
    expect(hook.result.current.rowsFor(bench.id)[0].restRemainingSeconds).toBe(89)
    hook.rerender({ repository, workout, entries, unit: 'kg', defaultRestSeconds: 90, now: completedAt + 90_000 })
    expect(hook.result.current.rowsFor(bench.id)[0].restRemainingSeconds).toBeUndefined()
  })

  it('picks up a deadline saved by the timer bar when it signals a change', async () => {
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    const done = await repository.setSetCompletion(planned.id, true)
    const completedAt = Date.parse(done.completedAt!)
    const entries = [bench]
    const hook = await loaded(mount(entries, { now: completedAt + 4_000 }), 1)
    expect(hook.result.current.rowsFor(bench.id)[0].restRemainingSeconds).toBe(86)

    localStorage.setItem(deadlineKey(planned.id), String(completedAt + 10_000))
    const { notifyWorkoutChanged } = await import('./workoutEvents')
    act(() => notifyWorkoutChanged())
    expect(hook.result.current.rowsFor(bench.id)[0].restRemainingSeconds).toBe(6)
  })
})

describe('useWorkoutSets set limit', () => {
  it('shows the repository\'s message as the status when adding a set fails', async () => {
    await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), 1)
    vi.spyOn(repository, 'addPlannedSet').mockRejectedValue(new Error('An exercise can have at most 50 sets.'))
    act(() => handlers(hook).onAddSet())
    await waitFor(() => expect(hook.result.current.status?.text).toBe('An exercise can have at most 50 sets.'))
    expect(hook.result.current.rowsFor(bench.id)).toHaveLength(1)
  })
})
