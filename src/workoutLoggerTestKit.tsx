import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { WorkoutLogger } from './WorkoutLogger'

/** Shared setup for the WorkoutLogger test files: an isolated repository per test and screen helpers (docs/TESTING.md §3). */
export const kit = { repository: undefined as unknown as WorkoutRepository }

export const BENCH = 'starter-barbell-bench-press'
export const PUSH_UP = 'starter-push-up'
export const PLANK = 'starter-plank'

/** Call once at the top level of a test file. */
export function useIsolatedRepository() {
  let databaseName = ''
  beforeEach(async () => {
    databaseName = `workout-logger-${Date.now()}-${Math.random()}`
    kit.repository = new WorkoutRepository(databaseName)
    await kit.repository.ensureStarterExercises()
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
}

export const mountLogger = (onExit: () => void = () => undefined) => render(<WorkoutLogger repository={kit.repository} onExit={onExit} />)

/** Workouts start on Home, so tests start one in the repository, then open the logger on it. */
export async function openWorkout(options: { name?: string; startedAt?: Date; onExit?: () => void } = {}) {
  const workout = await kit.repository.startOrResumeWorkout(options.name, options.startedAt)
  mountLogger(options.onExit)
  await screen.findByRole('heading', { level: 1 })
  return workout
}

export const exerciseName = async (id: string) => (await kit.repository.listExercises()).find((exercise) => exercise.id === id)!.name

/** Adds exercises (by catalog ID) through the "Add exercises" picker in one go. */
export async function addViaPicker(...ids: string[]) {
  const names = await Promise.all(ids.map(exerciseName))
  fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
  const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
  for (const name of names) fireEvent.click(await within(picker).findByRole('checkbox', { name }))
  fireEvent.click(within(picker).getByRole('button', { name: `Add (${names.length})` }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add exercises' })).toBeNull())
  // The card appears at once; its rows load right after.
  for (const name of names) await screen.findByRole('button', { name: `Set 1 options for ${name}` })
  return names
}

/** Accessible names of a set row's controls: `Reps for set 1 of Plank`, `Complete set 1 of Plank`. */
export const rowControl = (kind: 'Reps' | 'Load (kg)' | 'Time' | 'Complete', set: number, exercise: string) =>
  kind === 'Complete' ? `Complete set ${set} of ${exercise}` : `${kind} for set ${set} of ${exercise}`

export const checkbox = (set: number, exercise: string) => screen.getByRole('button', { name: rowControl('Complete', set, exercise) })

export async function confirmDialog(name: RegExp | string, button: string) {
  fireEvent.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: button }))
}

export function openMenu(label: string, item: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
  fireEvent.click(screen.getByRole('menuitem', { name: item }))
}

/** An earlier, finished workout with the given bench sets, so the next workout gets Previous values and prefilled rows. */
export async function finishedHistory(sets: Array<{ reps: number; kg: number }>, exerciseId = BENCH) {
  const earlier = await kit.repository.startOrResumeWorkout('Earlier', new Date(Date.now() - 86_400_000))
  const entry = await kit.repository.addExerciseToWorkout({ workoutId: earlier.id, exerciseId, order: 0 })
  for (const [order, set] of sets.entries()) {
    await kit.repository.saveSet({ workoutExerciseId: entry.id, order, reps: set.reps, loadAdjustmentKg: set.kg })
  }
  await kit.repository.completeWorkout(earlier.id)
}

export const statusText = () => screen.getAllByRole('status').map((node) => node.textContent).join(' ')
