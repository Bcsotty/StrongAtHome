import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
})
