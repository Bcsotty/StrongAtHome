import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActiveTimerBanner } from './ActiveTimerBanner'
import { restTimerStorageKey, stopwatchStorageKey } from './domain/timers'
import type { Exercise } from './domain/types'
import * as restAlerts from './restAlerts'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { notifyWorkoutChanged } from './workoutEvents'

vi.mock('./restAlerts', async (importOriginal) => ({ ...await importOriginal<typeof import('./restAlerts')>(), alertRestFinished: vi.fn(() => 'none') }))

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  localStorage.clear()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

async function seed(name: string) {
  databaseName = `${name}-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  const stamp = new Date().toISOString()
  const exercise: Exercise = { id: 'plank-exercise', name: 'Plank', measurementMode: 'time', category: 'Abs', equipment: 'Bodyweight', archived: false, createdAt: stamp, updatedAt: stamp }
  await repository.saveExercise(exercise)
  const workout = await repository.startOrResumeWorkout('Push day')
  const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, defaultRestSeconds: 90 })
  return { workout, entry }
}

const renderBanner = (activePage = 'Home') => render(<ActiveTimerBanner repository={repository} activePage={activePage} onOpenWorkout={() => undefined} />)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const restButton = () => screen.queryByRole('button', { name: 'Skip rest timer' })

describe('ActiveTimerBanner re-query policy', () => {
  it('reads IndexedDB on mount and not again on every tick', async () => {
    await seed('quiet')
    const read = vi.spyOn(repository, 'getActiveWorkout')
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    await sleep(2300)
    expect(read).toHaveBeenCalledTimes(1)
  }, 10_000)

  it('re-reads when the page becomes visible again', async () => {
    await seed('visible')
    const read = vi.spyOn(repository, 'getActiveWorkout')
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    } finally {
      Reflect.deleteProperty(document, 'visibilityState')
    }
  })

  it('starts the rest straight away when the workout reports a change, without waiting for a poll', async () => {
    const { entry } = await seed('signal')
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    expect(restButton()).toBeNull()
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    act(() => notifyWorkoutChanged())
    expect(await screen.findByRole('button', { name: 'Skip rest timer' }, { timeout: 1500 })).toBeTruthy()
  })

  it('still notices changes that were never signalled, within the safety-net interval', async () => {
    const { entry } = await seed('safety-net')
    const read = vi.spyOn(repository, 'getActiveWorkout')
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    expect(await screen.findByRole('button', { name: 'Skip rest timer' }, { timeout: 7000 })).toBeTruthy()
    expect(read.mock.calls.length).toBeLessThanOrEqual(3)
  }, 12_000)

  it('stops listening for changes once unmounted', async () => {
    await seed('unmount')
    const read = vi.spyOn(repository, 'getActiveWorkout')
    const view = renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    view.unmount()
    read.mockClear()
    notifyWorkoutChanged()
    await sleep(100)
    expect(read).not.toHaveBeenCalled()
  })
})

describe('ActiveTimerBanner timestamp sanity', () => {
  it('never schedules a timeout longer than 60 seconds, however long the rest is', async () => {
    const { entry } = await seed('long-rest')
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 3_000 })
    const delays: number[] = []
    const realSetTimeout = window.setTimeout.bind(window)
    vi.spyOn(window, 'setTimeout').mockImplementation(((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      delays.push(delay ?? 0)
      return realSetTimeout(handler, delay, ...args)
    }) as typeof window.setTimeout)
    renderBanner()
    await screen.findByRole('button', { name: 'Skip rest timer' })
    expect(delays.length).toBeGreaterThan(0)
    expect(Math.max(...delays)).toBeLessThanOrEqual(60_000)
  })

  it('ignores a stopwatch that starts in the future or more than a day ago', async () => {
    const { entry } = await seed('bad-stopwatch')
    localStorage.setItem(stopwatchStorageKey(entry.id), String(Date.now() + 600_000))
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    expect(screen.queryByText(/STOPWATCH/)).toBeNull()

    localStorage.setItem(stopwatchStorageKey(entry.id), String(Date.now() - 25 * 3_600_000))
    act(() => notifyWorkoutChanged())
    await sleep(300)
    expect(screen.queryByText(/STOPWATCH/)).toBeNull()
  })

  it('ignores a rest deadline far beyond any allowed rest', async () => {
    const { entry } = await seed('far-deadline')
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    localStorage.setItem(restTimerStorageKey(set.id), String(Date.now() + 10 * 24 * 3_600_000))
    renderBanner()
    await screen.findByRole('button', { name: 'Skip rest timer' })
    expect(screen.getByText(/^1:(29|30)$/)).toBeTruthy()
  })
})

describe('ActiveTimerBanner rest deadline keys', () => {
  it('removes the saved deadline once an extended rest has run out', async () => {
    const { entry } = await seed('finish-clears')
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 1 })
    localStorage.setItem(restTimerStorageKey(set.id), String(Date.now() + 1_200))
    renderBanner('Workout')
    await waitFor(() => expect(restAlerts.alertRestFinished).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(localStorage.getItem(restTimerStorageKey(set.id))).toBeNull()
  }, 15_000)

  it('keeps a skipped rest skipped, then removes its deadline once the original rest would have ended', async () => {
    const { entry } = await seed('skip-clears')
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 2 })
    renderBanner()
    fireEvent.click(await screen.findByRole('button', { name: 'Skip rest timer' }))
    expect(localStorage.getItem(restTimerStorageKey(set.id))).not.toBeNull()
    await sleep(500)
    expect(restButton()).toBeNull()

    await sleep(2000)
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(localStorage.getItem(restTimerStorageKey(set.id))).toBeNull())
    expect(restButton()).toBeNull()
    expect(restAlerts.alertRestFinished).not.toHaveBeenCalled()
  }, 15_000)

  it('prunes deadlines of sets that are not in the active workout, and keeps the live ones', async () => {
    const { entry } = await seed('prune')
    const live = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    localStorage.setItem(restTimerStorageKey(live.id), String(Date.now() + 30_000))
    localStorage.setItem(restTimerStorageKey('deleted-set'), String(Date.now() + 30_000))
    localStorage.setItem('unrelated', 'keep')
    renderBanner()
    await waitFor(() => expect(localStorage.getItem(restTimerStorageKey('deleted-set'))).toBeNull())
    expect(localStorage.getItem(restTimerStorageKey(live.id))).not.toBeNull()
    expect(localStorage.getItem('unrelated')).toBe('keep')
  })
})
