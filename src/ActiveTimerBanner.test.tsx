import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopwatchStorageKey, restTimerStorageKey } from './domain/timers'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import type { Exercise } from './domain/types'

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
  vi.restoreAllMocks()
})

describe('ActiveTimerBanner', () => {
  it('keeps active stopwatch and rest timers available outside the workout screen', async () => {
    databaseName = `sticky-timers-${Date.now()}-${Math.random()}`
    repository = new WorkoutRepository(databaseName)
    const exercise: Exercise = {
      id: 'plank-exercise',
      name: 'Plank',
      measurementMode: 'time',
      category: 'Abs',
      equipment: 'Bodyweight',
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await repository.saveExercise(exercise)
    const workout = await repository.startOrResumeWorkout('Timer test')
    const workoutExercise = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, defaultRestSeconds: 90 })
    const set = await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    const startedAt = Date.now() - 12_000
    localStorage.setItem(stopwatchStorageKey(workoutExercise.id), startedAt.toString())

    const onOpenWorkout = vi.fn()
    const { ActiveTimerBanner } = await import('./ActiveTimerBanner')
    render(<ActiveTimerBanner repository={repository} onOpenWorkout={onOpenWorkout} />)

    expect(await screen.findByText(/STOPWATCH · Plank/i)).toBeTruthy()
    expect(await screen.findByText(/REST · Plank/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /add 15 seconds to rest timer/i }))
    const newDeadline = Number(localStorage.getItem(restTimerStorageKey(set.id)))
    expect(newDeadline).toBeGreaterThan(Date.parse(set.createdAt) + 90_000)

    fireEvent.click(screen.getByRole('button', { name: 'Workout' }))
    expect(onOpenWorkout).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByLabelText(/active workout timers/i)).toBeTruthy())
  })

  it('announces state changes through a status region and not on every tick', async () => {
    databaseName = `timer-status-${Date.now()}-${Math.random()}`
    repository = new WorkoutRepository(databaseName)
    const stamp = new Date().toISOString()
    const exercise: Exercise = { id: 'plank-exercise', name: 'Plank', measurementMode: 'time', category: 'Abs', equipment: 'Bodyweight', archived: false, createdAt: stamp, updatedAt: stamp }
    await repository.saveExercise(exercise)
    const workout = await repository.startOrResumeWorkout('Status test')
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, defaultRestSeconds: 90 })
    const getActiveWorkout = vi.spyOn(repository, 'getActiveWorkout')

    const { ActiveTimerBanner } = await import('./ActiveTimerBanner')
    render(<ActiveTimerBanner repository={repository} onOpenWorkout={() => undefined} />)
    const status = screen.getByRole('status')
    expect(screen.queryByLabelText(/active workout timers/i)).toBeNull()
    // Wait until at least one refresh has completed so later changes are real changes.
    await waitFor(() => expect(getActiveWorkout.mock.calls.length).toBeGreaterThan(1), { timeout: 4000 })
    expect(status).toBeEmptyDOMElement()

    // Start: announced once.
    localStorage.setItem(stopwatchStorageKey(entry.id), (Date.now() - 5_000).toString())
    await waitFor(() => expect(status).toHaveTextContent('Stopwatch started for Plank'), { timeout: 4000 })
    const banner = screen.getByLabelText(/active workout timers/i)
    expect(banner).not.toHaveAttribute('aria-live')
    expect(banner.closest('[aria-live]')).toBeNull()
    expect(status).not.toContainElement(banner)

    // Ticks: the visible clock advances, the announcement does not change.
    const clock = within(banner).getByText(/^\d+:\d{2}$/)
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
    await waitFor(() => expect(status).toHaveTextContent('Stopwatch stopped for Plank'), { timeout: 4000 })

    // Rest starts with its duration, can be extended, then finishes.
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    await waitFor(() => expect(status).toHaveTextContent(/Rest started for Plank, 1 minute 30 seconds|Rest started for Plank, 1 minute 29 seconds/), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: /add 15 seconds to rest timer/i }))
    expect(status).toHaveTextContent(/Rest extended by 15 seconds, 1 minute \d+ seconds? remaining|Rest extended by 15 seconds, 1 minute remaining/)
    localStorage.setItem(restTimerStorageKey(set.id), (Date.now() + 1_200).toString())
    await waitFor(() => expect(status).toHaveTextContent('Rest finished for Plank'), { timeout: 5000 })
  }, 20_000)

  it('announces a skipped rest once and does not also announce it finishing', async () => {
    databaseName = `timer-skip-${Date.now()}-${Math.random()}`
    repository = new WorkoutRepository(databaseName)
    const stamp = new Date().toISOString()
    const exercise: Exercise = { id: 'plank-exercise', name: 'Plank', measurementMode: 'time', archived: false, createdAt: stamp, updatedAt: stamp }
    await repository.saveExercise(exercise)
    const workout = await repository.startOrResumeWorkout('Skip test')
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0, defaultRestSeconds: 90 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })

    const { ActiveTimerBanner } = await import('./ActiveTimerBanner')
    render(<ActiveTimerBanner repository={repository} onOpenWorkout={() => undefined} />)
    const status = screen.getByRole('status')
    const skip = await screen.findByRole('button', { name: /skip rest timer/i })
    // A rest that was already running when the app opened is not announced.
    expect(status).toBeEmptyDOMElement()

    fireEvent.click(skip)
    expect(status).toHaveTextContent('Rest skipped')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(status).toHaveTextContent('Rest skipped')
  }, 15_000)
})
