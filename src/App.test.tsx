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
