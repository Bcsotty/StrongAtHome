import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { closeWorkoutDatabase, DATABASE_NAME } from './storage/database'
import { workoutRepository } from './storage/repository'
import { restTimerStorageKey, stopwatchStorageKey } from './domain/timers'

afterEach(async () => {
  cleanup()
  localStorage.clear()
  await closeWorkoutDatabase()
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('App test database deletion was blocked.'))
  })
  vi.restoreAllMocks()
})

async function seedCompletedWorkout(name: string) {
  const now = new Date().toISOString()
  await workoutRepository.saveExercise({ id: 'app-seed-exercise', name: 'Push-up', measurementMode: 'reps', archived: false, createdAt: now, updatedAt: now })
  const workout = await workoutRepository.startOrResumeWorkout(name)
  const entry = await workoutRepository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: 'app-seed-exercise', order: 0 })
  await workoutRepository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 10 })
  await workoutRepository.completeWorkout(workout.id)
}

describe('app shell', () => {
  it('shows the home screen and local data notice', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: /a little stronger, every day/i })).toBeTruthy()
    expect(screen.getByText(/your workout data will stay on this device/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /start or resume workout/i })).toBeEnabled()
  })

  it('switches to dark theme and stores the preference', async () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: /switch to dark theme/i }))
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
    expect(localStorage.getItem('strong-at-home-theme')).toBe('dark')

    await vi.waitFor(async () => expect((await (await import('./storage/repository')).workoutRepository.getPreferences()).theme).toBe('dark'))
  })

  it('restores a previously selected dark theme', async () => {
    localStorage.setItem('strong-at-home-theme', 'dark')
    render(<App />)

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(screen.getByRole('button', { name: /switch to light theme/i }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps the active workout action and theme control reachable from Home', () => {
    render(<App />)

    expect(screen.getByRole('button', { name: /start or resume workout/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: /switch to dark theme/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Exercises' })).toBeEnabled()
  })

  it('shows live home stats and recent sessions for completed workouts', async () => {
    await seedCompletedWorkout('Morning push')
    render(<App />)

    await waitFor(() => expect(screen.getByText('workouts').previousElementSibling?.textContent).toBe('1'))
    expect(screen.getByText('this week').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText('day streak').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText(/last workout/i)).toBeTruthy()
    expect(screen.queryByText(/your first session is waiting/i)).toBeNull()
    expect(screen.getByRole('heading', { name: /recent sessions/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /morning push/i })).toBeTruthy()
  })

  it('keeps the empty home note when there is no history', async () => {
    render(<App />)

    expect(await screen.findByText(/your first session is waiting/i)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /recent sessions/i })).toBeNull()
  })

  it('opens History from the nav and lists workouts', async () => {
    await seedCompletedWorkout('Evening pull')
    render(<App />)

    const historyButton = screen.getByRole('button', { name: 'History' })
    expect(historyButton).toBeEnabled()
    fireEvent.click(historyButton)

    expect(await screen.findByRole('heading', { level: 1, name: /history/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'History' }).getAttribute('aria-current')).toBe('page')
    expect(await screen.findByRole('button', { name: /evening pull/i })).toBeTruthy()
  })

  it('opens a recent session straight into its History detail', async () => {
    await seedCompletedWorkout('Quick legs')
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: /quick legs/i }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Quick legs' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /back to history/i })).toBeTruthy()
  })

  it('updates every theme-color meta tag when the theme changes', async () => {
    const metas = [document.createElement('meta'), document.createElement('meta')]
    metas.forEach((meta, index) => {
      meta.name = 'theme-color'
      meta.content = '#123456'
      if (index === 1) meta.media = '(prefers-color-scheme: dark)'
      document.head.append(meta)
    })
    try {
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: /switch to dark theme/i }))
      await waitFor(() => expect(metas.map((meta) => meta.content)).toEqual(['#111712', '#111712']))

      fireEvent.click(screen.getByRole('button', { name: /switch to light theme/i }))
      await waitFor(() => expect(metas.map((meta) => meta.content)).toEqual(['#f6f5f0', '#f6f5f0']))
    } finally {
      metas.forEach((meta) => meta.remove())
    }
  })

  it('keeps an active stopwatch visible after navigating away from the workout page', async () => {
    const now = new Date().toISOString()
    const exercise = {
      id: 'app-timer-exercise',
      name: 'App timer plank',
      measurementMode: 'time' as const,
      archived: false,
      createdAt: now,
      updatedAt: now,
    }
    await workoutRepository.saveExercise(exercise)
    const workout = await workoutRepository.startOrResumeWorkout('Timer visibility')
    const entry = await workoutRepository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
      const savedSet = await workoutRepository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30, restSecondsAfter: 90 })
    localStorage.setItem(stopwatchStorageKey(entry.id), (Date.now() - 5_000).toString())
    render(<App />)

    expect(await screen.findByText(/STOPWATCH · App timer plank/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Exercises' }))
    expect(await screen.findByRole('heading', { name: 'Exercises.' })).toBeTruthy()
    expect(screen.getByText(/STOPWATCH · App timer plank/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /add 15 seconds to rest timer/i }))
    expect(Number(localStorage.getItem(restTimerStorageKey(savedSet.id)))).toBeGreaterThan(Date.parse(savedSet.createdAt) + 90_000)
  })
})
