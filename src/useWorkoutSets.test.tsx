import 'fake-indexeddb/auto'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoadUnit, SetEntry, Workout, WorkoutExercise } from './domain/types'
import { stopwatchStorageKey } from './domain/timers'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { useWorkoutSets, type UseWorkoutSetsArgs } from './useWorkoutSets'

const BENCH = 'starter-barbell-bench-press'
const PUSH_UP = 'starter-push-up'
const PLANK = 'starter-plank'

let databaseName = ''
let repository: WorkoutRepository
let workout: Workout

beforeEach(async () => {
  databaseName = `workout-sets-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  await repository.ensureStarterExercises()
  workout = await repository.startOrResumeWorkout('Today')
})

afterEach(async () => {
  cleanup()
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

async function addEntry(exerciseId: string, options: { seed?: boolean; target?: Workout } = {}): Promise<WorkoutExercise> {
  return repository.addExerciseToWorkout({
    workoutId: (options.target ?? workout).id, exerciseId, order: 0, defaultRestSeconds: 60, seedPlannedSets: options.seed ?? false,
  })
}

/** A finished earlier workout with bench sets, after which a new active workout is started. */
async function startAfterHistory(sets: Array<{ reps: number; kg?: number }>, exerciseId = BENCH) {
  const earlier = await addEntry(exerciseId)
  for (const [order, set] of sets.entries()) await repository.saveSet({ workoutExerciseId: earlier.id, order, reps: set.reps, loadAdjustmentKg: set.kg })
  await repository.completeWorkout(workout.id)
  workout = await repository.startOrResumeWorkout('Today')
}

function mount(entries: WorkoutExercise[], overrides: Partial<UseWorkoutSetsArgs> = {}) {
  const initial: UseWorkoutSetsArgs = { repository, workout, entries, unit: 'kg' as LoadUnit, defaultRestSeconds: 90, now: Date.now(), ...overrides }
  return renderHook((props: UseWorkoutSetsArgs) => useWorkoutSets(props), { initialProps: initial })
}

const stored = (entry: WorkoutExercise): Promise<SetEntry[]> => repository.listSets(entry.id)

async function loaded(hook: ReturnType<typeof mount>, entry: WorkoutExercise, count: number) {
  await waitFor(() => expect(hook.result.current.rowsFor(entry.id)).toHaveLength(count))
  return hook
}

const row = (hook: ReturnType<typeof mount>, entry: WorkoutExercise, index: number) => hook.result.current.rowsFor(entry.id)[index]

describe('useWorkoutSets', () => {
  it('shows the previous session in the Previous column and seeds the drafts from it', async () => {
    await startAfterHistory([{ reps: 5, kg: 20 }, { reps: 6, kg: 22.5 }])
    const bench = await addEntry(BENCH, { seed: true })
    const hook = await loaded(mount([bench]), bench, 2)

    expect(hook.result.current.loading).toBe(false)
    expect(row(hook, bench, 0)).toMatchObject({ number: 1, previous: '+20 kg × 5', reps: '5', load: '20', completed: false, hasRest: true, restSeconds: 60 })
    expect(row(hook, bench, 1)).toMatchObject({ number: 2, previous: '+22.5 kg × 6', reps: '6', load: '22.5' })
  })

  it('shows a dash-free empty previous and blank drafts when there is no history', async () => {
    const bench = await addEntry(BENCH)
    await repository.addPlannedSet(bench.id)
    const hook = await loaded(mount([bench]), bench, 1)
    expect(row(hook, bench, 0)).toMatchObject({ previous: undefined, reps: '', load: '', durationSeconds: '' })
  })

  it('completes a set, reports a new best, and falls back to a plain message otherwise', async () => {
    await startAfterHistory([{ reps: 5, kg: 20 }])
    const bench = await addEntry(BENCH, { seed: true })
    const hook = await loaded(mount([bench]), bench, 1)
    const handlers = hook.result.current.handlersFor(bench)
    const [first] = await stored(bench)

    act(() => handlers.onChange(first.id, { reps: '6' }))
    act(() => handlers.onToggleComplete(first.id))
    await waitFor(() => expect(row(hook, bench, 0).completed).toBe(true))
    expect(hook.result.current.status?.text).toBe('Logged best: Most reps.')
    expect((await stored(bench))[0]).toMatchObject({ reps: 6, loadAdjustmentKg: 20 })
    expect((await stored(bench))[0].completedAt).toBeDefined()

    act(() => hook.result.current.handlersFor(bench).onAddSet())
    await loaded(hook, bench, 2)
    const second = (await stored(bench))[1]
    act(() => hook.result.current.handlersFor(bench).onChange(second.id, { reps: '4' }))
    act(() => hook.result.current.handlersFor(bench).onToggleComplete(second.id))
    await waitFor(() => expect(hook.result.current.status?.text).toBe('Set 2 complete'))
  })

  it('refuses to complete a set with no reps and shows the error on the row', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id)
    const hook = await loaded(mount([bench]), bench, 1)

    act(() => hook.result.current.handlersFor(bench).onToggleComplete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).error).toBe('Enter reps to complete this set.'))
    expect(row(hook, bench, 0).completed).toBe(false)
    expect((await stored(bench))[0].completedAt).toBeUndefined()

    act(() => hook.result.current.handlersFor(bench).onChange(planned.id, { reps: '8' }))
    expect(row(hook, bench, 0).error).toBeUndefined()
  })

  it('rejects invalid reps on complete without writing', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id)
    const hook = await loaded(mount([bench]), bench, 1)
    act(() => hook.result.current.handlersFor(bench).onChange(planned.id, { reps: '0' }))
    act(() => hook.result.current.handlersFor(bench).onToggleComplete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).error).toBe('Enter reps from 1 to 10000.'))
    expect((await stored(bench))[0].completedAt).toBeUndefined()
  })

  it('uncompletes a completed set', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    await repository.setSetCompletion(planned.id, true)
    const hook = await loaded(mount([bench]), bench, 1)
    expect(row(hook, bench, 0).completed).toBe(true)

    act(() => hook.result.current.handlersFor(bench).onToggleComplete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).completed).toBe(false))
    expect((await stored(bench))[0]).toMatchObject({ reps: 5, completedAt: undefined })
  })

  it('saves a valid edit on blur but not an invalid one, and never saves a completed row with its reps cleared', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), bench, 1)
    const call = () => hook.result.current.handlersFor(bench)

    act(() => call().onChange(planned.id, { reps: '8' }))
    expect((await stored(bench))[0].reps).toBe(5) // typing alone does not save
    act(() => call().onCommit(planned.id))
    await waitFor(async () => expect((await stored(bench))[0].reps).toBe(8))

    act(() => call().onChange(planned.id, { reps: 'abc' }))
    act(() => call().onCommit(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).error).toBe('Enter reps from 1 to 10000.'))
    expect((await stored(bench))[0].reps).toBe(8)

    act(() => call().onChange(planned.id, { reps: '8' }))
    act(() => call().onToggleComplete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).completed).toBe(true))
    act(() => call().onChange(planned.id, { reps: '' }))
    act(() => call().onCommit(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).error).toBe('Enter reps to complete this set.'))
    expect((await stored(bench))[0]).toMatchObject({ reps: 8 })
    expect((await stored(bench))[0].completedAt).toBeDefined()
  })

  it('keeps completion when a completed row is edited and committed', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    await repository.setSetCompletion(planned.id, true)
    const hook = await loaded(mount([bench]), bench, 1)
    act(() => hook.result.current.handlersFor(bench).onChange(planned.id, { reps: '7' }))
    act(() => hook.result.current.handlersFor(bench).onCommit(planned.id))
    await waitFor(async () => expect((await stored(bench))[0].reps).toBe(7))
    expect((await stored(bench))[0].completedAt).toBeDefined()
  })

  it('adds a set prefilled from the previous session at that index, else from the last row', async () => {
    await startAfterHistory([{ reps: 5, kg: 20 }, { reps: 6, kg: 25 }])
    const bench = await addEntry(BENCH)
    await repository.addPlannedSet(bench.id, { reps: 9, loadAdjustmentKg: 30 })
    const hook = await loaded(mount([bench]), bench, 1)

    act(() => hook.result.current.handlersFor(bench).onAddSet())
    await loaded(hook, bench, 2)
    expect(row(hook, bench, 1)).toMatchObject({ previous: '+25 kg × 6', reps: '6', load: '25', restSeconds: 60 })

    act(() => hook.result.current.handlersFor(bench).onChange(row(hook, bench, 1).id, { reps: '11' }))
    act(() => hook.result.current.handlersFor(bench).onAddSet())
    await loaded(hook, bench, 3)
    expect(row(hook, bench, 2)).toMatchObject({ previous: undefined, reps: '11', load: '25' })
    const added = (await stored(bench))[2]
    expect(added).toMatchObject({ reps: 11, loadAdjustmentKg: 25 })
    expect(added.completedAt).toBeUndefined()
  })

  it('deletes a set, renumbers the rest and announces it', async () => {
    const bench = await addEntry(BENCH)
    for (const reps of [5, 6, 7]) await repository.addPlannedSet(bench.id, { reps })
    const hook = await loaded(mount([bench]), bench, 3)

    act(() => hook.result.current.handlersFor(bench).onDelete(row(hook, bench, 1).id))
    await loaded(hook, bench, 2)
    expect(hook.result.current.rowsFor(bench.id).map((r) => [r.number, r.reps])).toEqual([[1, '5'], [2, '7']])
    expect(hook.result.current.status?.text).toBe('Set 2 deleted')
    expect((await stored(bench)).map((set) => set.order)).toEqual([0, 1])
  })

  it('emits a new status event with a larger id when the same message repeats', async () => {
    const bench = await addEntry(BENCH)
    for (const reps of [5, 6, 7]) await repository.addPlannedSet(bench.id, { reps })
    const hook = await loaded(mount([bench]), bench, 3)

    act(() => hook.result.current.handlersFor(bench).onDelete(row(hook, bench, 1).id))
    await loaded(hook, bench, 2)
    const first = hook.result.current.status
    expect(first?.text).toBe('Set 2 deleted')

    act(() => hook.result.current.handlersFor(bench).onDelete(row(hook, bench, 1).id))
    await loaded(hook, bench, 1)
    const second = hook.result.current.status
    expect(second?.text).toBe('Set 2 deleted')
    expect(second!.id).toBeGreaterThan(first!.id)
  })

  it('toggles, changes and removes the rest after a set, persisting 0', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), bench, 1)
    const call = () => hook.result.current.handlersFor(bench)

    act(() => call().onToggleRest(planned.id))
    await waitFor(() => expect(row(hook, bench, 0)).toMatchObject({ hasRest: false, restSeconds: 0 }))
    expect((await stored(bench))[0].restSecondsAfter).toBe(0)

    act(() => call().onToggleRest(planned.id))
    await waitFor(() => expect(row(hook, bench, 0)).toMatchObject({ hasRest: true, restSeconds: 60 }))

    act(() => call().onRestChange(planned.id, 45))
    await waitFor(() => expect(row(hook, bench, 0).restSeconds).toBe(45))
    expect((await stored(bench))[0].restSecondsAfter).toBe(45)

    act(() => call().onRestDelete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).hasRest).toBe(false))
    expect((await stored(bench))[0].restSecondsAfter).toBe(0)
  })

  it('flips the sign of the load and saves it', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, loadAdjustmentKg: 15 })
    const hook = await loaded(mount([bench]), bench, 1)

    act(() => hook.result.current.handlersFor(bench).onToggleLoadSign?.(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).load).toBe('-15'))
    expect((await stored(bench))[0].loadAdjustmentKg).toBe(-15)

    act(() => hook.result.current.handlersFor(bench).onToggleLoadSign?.(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).load).toBe('15'))
    expect((await stored(bench))[0].loadAdjustmentKg).toBe(15)
  })

  it('counts down the rest on the most recently completed row only', async () => {
    const bench = await addEntry(BENCH)
    const first = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    const second = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    await repository.setSetCompletion(first.id, true)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await repository.setSetCompletion(second.id, true)
    const hook = await loaded(mount([bench], { now: Date.now() }), bench, 2)

    expect(row(hook, bench, 0).restRemainingSeconds).toBeUndefined()
    expect(row(hook, bench, 1).restRemainingSeconds).toBeGreaterThan(80)
    expect(row(hook, bench, 1).restRemainingSeconds).toBeLessThanOrEqual(90)

    hook.rerender({ repository, workout, entries: [bench], unit: 'kg', defaultRestSeconds: 90, now: Date.now() + 100_000 })
    expect(row(hook, bench, 1).restRemainingSeconds).toBeUndefined()
  })

  it('honours a skipped rest saved by the timer bar', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, restSecondsAfter: 90 })
    const done = await repository.setSetCompletion(planned.id, true)
    localStorage.setItem(`strong-at-home-rest-timer:${planned.id}`, String(Date.parse(done.completedAt!) + 10_000))
    const hook = await loaded(mount([bench], { now: Date.parse(done.completedAt!) + 4_000 }), bench, 1)
    expect(row(hook, bench, 0).restRemainingSeconds).toBe(6)
  })

  it('starts a stopwatch, then stops it into the first incomplete row without completing it', async () => {
    const plank = await addEntry(PLANK)
    const done = await repository.addPlannedSet(plank.id, { durationSeconds: 30 })
    await repository.setSetCompletion(done.id, true)
    const target = await repository.addPlannedSet(plank.id)
    const hook = await loaded(mount([plank]), plank, 2)
    expect(hook.result.current.hasRunningStopwatch).toBe(false)

    const t0 = 1_800_000_000_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0)
    act(() => hook.result.current.handlersFor(plank).onToggleStopwatch())
    expect(localStorage.getItem(stopwatchStorageKey(plank.id))).toBe(String(t0))
    expect(hook.result.current.hasRunningStopwatch).toBe(true)
    hook.rerender({ repository, workout, entries: [plank], unit: 'kg', defaultRestSeconds: 90, now: t0 + 12_900 })
    expect(hook.result.current.stopwatchFor(plank.id)).toEqual({ running: true, elapsedSeconds: 12 })

    clock.mockReturnValue(t0 + 75_000)
    act(() => hook.result.current.handlersFor(plank).onToggleStopwatch())
    clock.mockRestore()
    expect(hook.result.current.hasRunningStopwatch).toBe(false)
    expect(hook.result.current.stopwatchFor(plank.id)).toEqual({ running: false, elapsedSeconds: 0 })
    expect(localStorage.getItem(stopwatchStorageKey(plank.id))).toBeNull()
    // The stored write lands before the hook state is replaced: wait for both.
    await waitFor(async () => {
      expect((await stored(plank))[1].durationSeconds).toBe(75)
      expect(row(hook, plank, 1)).toMatchObject({ id: target.id, durationSeconds: '1:15', completed: false })
    })
    expect((await stored(plank))[1].completedAt).toBeUndefined()
    expect((await stored(plank))[0].durationSeconds).toBe(30)
  })

  it('restores a running stopwatch from storage', async () => {
    const plank = await addEntry(PLANK)
    await repository.addPlannedSet(plank.id)
    const startedAt = Date.now() - 30_000
    localStorage.setItem(stopwatchStorageKey(plank.id), String(startedAt))
    const hook = await loaded(mount([plank], { now: startedAt + 30_000 }), plank, 1)
    expect(hook.result.current.hasRunningStopwatch).toBe(true)
    expect(hook.result.current.stopwatchFor(plank.id)).toEqual({ running: true, elapsedSeconds: 30 })
  })

  it('loads entries added later and drops removed ones', async () => {
    const bench = await addEntry(BENCH, { seed: true })
    const hook = await loaded(mount([bench]), bench, 1)
    const pushUp = await addEntry(PUSH_UP, { seed: true })
    hook.rerender({ repository, workout, entries: [bench, pushUp], unit: 'kg', defaultRestSeconds: 90, now: Date.now() })
    await loaded(hook, pushUp, 1)
    expect(hook.result.current.loading).toBe(false)

    hook.rerender({ repository, workout, entries: [pushUp], unit: 'kg', defaultRestSeconds: 90, now: Date.now() })
    expect(hook.result.current.rowsFor(bench.id)).toEqual([])
    expect(hook.result.current.rowsFor(pushUp.id)).toHaveLength(1)
  })

  it('reloads one entry after its sets changed elsewhere', async () => {
    const bench = await addEntry(BENCH)
    await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), bench, 1)
    await repository.addPlannedSet(bench.id, { reps: 6 })
    await act(async () => { await hook.result.current.reloadEntry(bench.id) })
    expect(hook.result.current.rowsFor(bench.id).map((r) => r.reps)).toEqual(['5', '6'])
  })

  it('shows the repository error on the row when a write is rejected', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5 })
    const hook = await loaded(mount([bench]), bench, 1)
    vi.spyOn(repository, 'setSetCompletion').mockRejectedValue(new Error('Boom.'))
    act(() => hook.result.current.handlersFor(bench).onToggleComplete(planned.id))
    await waitFor(() => expect(row(hook, bench, 0).error).toBe('Boom.'))
    expect(row(hook, bench, 0).completed).toBe(false)
  })

  it('shows kilograms in the unit the user chose and keeps unchanged load text exact', async () => {
    const bench = await addEntry(BENCH)
    const planned = await repository.addPlannedSet(bench.id, { reps: 5, loadAdjustmentKg: 4.5 })
    const hook = await loaded(mount([bench], { unit: 'lb' }), bench, 1)
    expect(row(hook, bench, 0).load).toBe('9.92')

    act(() => hook.result.current.handlersFor(bench).onCommit(planned.id))
    act(() => hook.result.current.handlersFor(bench).onChange(planned.id, { reps: '6' }))
    act(() => hook.result.current.handlersFor(bench).onCommit(planned.id))
    await waitFor(async () => expect((await stored(bench))[0].reps).toBe(6))
    expect((await stored(bench))[0].loadAdjustmentKg).toBe(4.5)
  })
})
