import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActiveTimerBanner } from './ActiveTimerBanner'
import { stopwatchStorageKey, restTimerStorageKey } from './domain/timers'
import * as restAlerts from './restAlerts'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { notifyWorkoutChanged } from './workoutEvents'
import type { Exercise } from './domain/types'

vi.mock('./restAlerts', async (importOriginal) => ({ ...await importOriginal<typeof import('./restAlerts')>(), alertRestFinished: vi.fn(() => 'none') }))

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  localStorage.clear()
  if (databaseName) {
    await closeWorkoutDatabase(databaseName)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
  }
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

async function seed(name: string, options: { startedAgoMs?: number; workoutName?: string | undefined } = {}) {
  databaseName = `${name}-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  const stamp = new Date().toISOString()
  const exercise: Exercise = { id: 'plank-exercise', name: 'Plank', measurementMode: 'time', category: 'Abs', equipment: 'Bodyweight', archived: false, createdAt: stamp, updatedAt: stamp }
  await repository.saveExercise(exercise)
  const started = await repository.startOrResumeWorkout('workoutName' in options ? options.workoutName : 'Push day')
  const workout = options.startedAgoMs ? { ...started, startedAt: new Date(Date.now() - options.startedAgoMs).toISOString() } : started
  if (workout !== started) await repository.saveWorkout(workout)
  const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, defaultRestSeconds: 90 })
  return { workout, entry }
}

const renderBanner = (activePage = 'Home', onOpenWorkout: () => void = () => undefined) =>
  render(<ActiveTimerBanner repository={repository} activePage={activePage} onOpenWorkout={onOpenWorkout} />)

describe('ActiveTimerBanner minimized-workout bar', () => {
  it('shows the workout name, elapsed time, stopwatch and rest, and opens the workout from anywhere on the bar', async () => {
    const { entry } = await seed('bar', { startedAgoMs: 65_000 })
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    localStorage.setItem(stopwatchStorageKey(entry.id), (Date.now() - 12_000).toString())
    const onOpenWorkout = vi.fn()
    renderBanner('Home', onOpenWorkout)

    const bar = await screen.findByLabelText(/active workout timers/i)
    expect(within(bar).getByText('Push day')).toBeTruthy()
    expect(within(bar).getByText(/^1:(0\d|1\d)$/, { selector: '.timer-bar-elapsed' })).toBeTruthy()
    expect(await within(bar).findByText(/STOPWATCH · Plank/i)).toBeTruthy()
    expect(within(bar).getByText(/REST · Plank/i)).toBeTruthy()
    expect(within(bar).getByText(/^1:(29|30)$/)).toBeTruthy()

    fireEvent.click(within(bar).getByRole('button', { name: 'Open workout Push day' }))
    expect(onOpenWorkout).toHaveBeenCalledOnce()

    fireEvent.click(within(bar).getByRole('button', { name: 'Add 15 seconds to rest timer' }))
    expect(Number(localStorage.getItem(restTimerStorageKey(set.id)))).toBeGreaterThan(Date.parse(set.completedAt!) + 90_000)
    expect(within(bar).getByText(/^1:(44|45)$/)).toBeTruthy()
    expect(onOpenWorkout).toHaveBeenCalledOnce()
  })

  it('has one button that opens the workout, and the rest controls are siblings of it rather than nested in it', async () => {
    const { entry } = await seed('structure')
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    renderBanner()
    const bar = await screen.findByLabelText(/active workout timers/i)
    await within(bar).findByRole('button', { name: 'Skip rest timer' })
    const open = within(bar).getByRole('button', { name: 'Open workout Push day' })
    expect(open.querySelector('button')).toBeNull()
    expect(open.contains(within(bar).getByRole('button', { name: 'Skip rest timer' }))).toBe(false)
    expect(within(bar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Open workout Push day', 'Skip rest timer', 'Add 15 seconds to rest timer'])
  })

  it('uses the automatic name for an unnamed workout', async () => {
    await seed('unnamed', { workoutName: undefined })
    renderBanner()
    expect(await screen.findByRole('button', { name: /^Open workout \w[\w ]* workout$/ })).toBeTruthy()
  })

  it('does not show a bar when no workout is in progress', async () => {
    databaseName = `idle-${Date.now()}-${Math.random()}`
    repository = new WorkoutRepository(databaseName)
    renderBanner()
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()
  })

  it('hides the bar on the Workout page but keeps tracking and announcing rest there', async () => {
    const { entry } = await seed('workout-page')
    renderBanner('Workout')
    const status = screen.getByRole('status')
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()

    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    await waitFor(() => expect(status).toHaveTextContent(/Rest started for Plank/), { timeout: 4000 })
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()
  }, 15_000)

  it('shows the bar when the user leaves the Workout page, and reserves room for it at the end of the page', async () => {
    await seed('navigate')
    const view = renderBanner('Workout')
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()
    expect(document.documentElement.classList.contains('has-timer-bar')).toBe(false)
    view.rerender(<ActiveTimerBanner repository={repository} activePage="Settings" onOpenWorkout={() => undefined} />)
    expect(await screen.findByLabelText(/active workout timers/i)).toBeTruthy()
    expect(document.documentElement.classList.contains('has-timer-bar')).toBe(true)
    view.unmount()
    expect(document.documentElement.classList.contains('has-timer-bar')).toBe(false)
  }, 10_000)
})

describe('ActiveTimerBanner rest alerts', () => {
  it('announces state changes through a status region and not on every tick', async () => {
    const { entry } = await seed('timer-status')
    const getActiveWorkout = vi.spyOn(repository, 'getActiveWorkout')
    renderBanner()
    const status = screen.getByRole('status')
    // Wait until the first refresh has completed so later changes are real changes.
    await waitFor(() => expect(getActiveWorkout).toHaveBeenCalled())
    await screen.findByLabelText(/active workout timers/i)
    expect(status).toBeEmptyDOMElement()

    // Start: announced once.
    localStorage.setItem(stopwatchStorageKey(entry.id), (Date.now() - 5_000).toString())
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(status).toHaveTextContent('Stopwatch started for Plank'), { timeout: 4000 })
    const banner = screen.getByLabelText(/active workout timers/i)
    expect(banner).not.toHaveAttribute('aria-live')
    expect(banner.closest('[aria-live]')).toBeNull()
    expect(status).not.toContainElement(banner)

    // Ticks: the visible clock advances, the announcement does not change.
    const clock = within(banner).getByText(/^0:(0[5-9]|1\d)$/, { selector: '.timer-bar-item strong' })
    const before = clock.textContent
    const mutations: string[] = []
    const observer = new MutationObserver(() => mutations.push(status.textContent ?? ''))
    observer.observe(status, { childList: true, characterData: true, subtree: true })
    await new Promise((resolve) => setTimeout(resolve, 2300))
    observer.disconnect()
    expect(clock.textContent).not.toBe(before)
    expect(mutations).toEqual([])
    expect(status).toHaveTextContent('Stopwatch started for Plank')

    // Stop: announced.
    localStorage.removeItem(stopwatchStorageKey(entry.id))
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(status).toHaveTextContent('Stopwatch stopped for Plank'), { timeout: 4000 })

    // Rest starts with its duration, can be extended, then finishes with exactly one alert.
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(status).toHaveTextContent(/Rest started for Plank, 1 minute 30 seconds|Rest started for Plank, 1 minute 29 seconds/), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: /add 15 seconds to rest timer/i }))
    expect(status).toHaveTextContent(/Rest extended by 15 seconds, 1 minute \d+ seconds? remaining|Rest extended by 15 seconds, 1 minute remaining/)
    expect(restAlerts.alertRestFinished).not.toHaveBeenCalled()
    const deadline = Date.now() + 1_200
    localStorage.setItem(restTimerStorageKey(set.id), deadline.toString())
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(status).toHaveTextContent('Rest finished for Plank'), { timeout: 5000 })
    expect(restAlerts.alertRestFinished).toHaveBeenCalledOnce()
    expect(restAlerts.alertRestFinished).toHaveBeenCalledWith(expect.objectContaining({ setId: set.id, endsAt: deadline, label: 'Plank' }), expect.any(Number))
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(restAlerts.alertRestFinished).toHaveBeenCalledOnce()
  }, 25_000)

  it('also alerts while on the Workout page, where the bar is hidden', async () => {
    const { entry } = await seed('alert-on-workout')
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    localStorage.setItem(restTimerStorageKey(set.id), (Date.now() + 1_200).toString())
    renderBanner('Workout')
    // The alert fires inside the timer effect, but the status text commits a render later: wait for both.
    await waitFor(() => {
      expect(restAlerts.alertRestFinished).toHaveBeenCalledOnce()
      expect(screen.getByRole('status')).toHaveTextContent('Rest finished for Plank')
    }, { timeout: 5000 })
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()
  }, 15_000)

  it('announces a skipped rest once and neither announces it finishing nor alerts', async () => {
    const { entry } = await seed('timer-skip')
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    renderBanner()
    const status = screen.getByRole('status')
    const skip = await screen.findByRole('button', { name: /skip rest timer/i })
    // A rest that was already running when the app opened is not announced.
    expect(status).toBeEmptyDOMElement()

    fireEvent.click(skip)
    expect(status).toHaveTextContent('Rest skipped')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(status).toHaveTextContent('Rest skipped')
    expect(restAlerts.alertRestFinished).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /skip rest timer/i })).toBeNull()
  }, 15_000)

  it('stays silent for a rest that already elapsed before the app opened', async () => {
    const { entry } = await seed('elapsed-at-mount')
    const completedAt = new Date(Date.now() - 100_000).toISOString()
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90, completedAt })
    renderBanner()
    await new Promise((resolve) => setTimeout(resolve, 2300))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(restAlerts.alertRestFinished).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /skip rest timer/i })).toBeNull()
  }, 15_000)

  it('does not start a rest for a planned set that has not been checked done, and honors a 0 second rest', async () => {
    const { entry } = await seed('planned')
    const planned = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    await repository.updateSet({ ...planned, completedAt: undefined })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 1, durationSeconds: 30, restSecondsAfter: 0 })
    renderBanner()
    await screen.findByLabelText(/active workout timers/i)
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(screen.queryByRole('button', { name: /skip rest timer/i })).toBeNull()
    expect(screen.queryByText(/REST ·/)).toBeNull()
  }, 10_000)

  it('does not alert, and drops the bar, when the workout is finished during a rest', async () => {
    const { workout, entry } = await seed('finish-during-rest')
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    renderBanner()
    await screen.findByRole('button', { name: /skip rest timer/i })
    await repository.completeWorkout(workout.id)
    act(() => notifyWorkoutChanged())
    await waitFor(() => expect(screen.queryByLabelText(/active workout timers/i)).toBeNull(), { timeout: 4000 })
    expect(restAlerts.alertRestFinished).not.toHaveBeenCalled()
  }, 15_000)
})
