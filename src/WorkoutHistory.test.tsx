import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkoutHistory } from './WorkoutHistory'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { toKilograms } from './domain/units'
import type { LoadUnit, MeasurementMode, SetEntryDraft } from './domain/types'
import { autoWorkoutName } from './domain/workoutNames'

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  if (!databaseName) return
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
  databaseName = ''
})

function createRepository() {
  databaseName = `workout-history-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  return repository
}

interface SeedExercise {
  id: string
  name: string
  mode: MeasurementMode
  sets: Omit<SetEntryDraft, 'workoutExerciseId' | 'order'>[]
}

async function seedWorkout(input: {
  id: string
  name?: string
  notes?: string
  startedAt: string
  completedAt?: string
  exercises: SeedExercise[]
}) {
  const workout = {
    id: input.id,
    name: input.name,
    notes: input.notes,
    startedAt: input.startedAt,
    createdAt: input.startedAt,
    updatedAt: input.startedAt,
  }
  await repository.saveWorkout(workout)
  const created: { entryId: string; setIds: string[] }[] = []
  for (const [order, exercise] of input.exercises.entries()) {
    const now = '2025-01-01T00:00:00.000Z'
    await repository.saveExercise({
      id: exercise.id, name: exercise.name, measurementMode: exercise.mode, archived: false, createdAt: now, updatedAt: now,
    })
    const entry = await repository.addExerciseToWorkout({ workoutId: input.id, exerciseId: exercise.id, order })
    const setIds: string[] = []
    for (const [index, set] of exercise.sets.entries()) {
      setIds.push((await repository.saveSet({ ...set, workoutExerciseId: entry.id, order: index })).id)
    }
    created.push({ entryId: entry.id, setIds })
  }
  if (input.completedAt !== undefined) {
    await repository.saveWorkout({ ...workout, completedAt: input.completedAt, updatedAt: input.completedAt })
  }
  return created
}

const benchPress: SeedExercise = {
  id: 'bench', name: 'Bench press', mode: 'reps-load',
  sets: [{ reps: 8, loadAdjustmentKg: 40, restSecondsAfter: 90 }, { reps: 6, loadAdjustmentKg: 45 }, { reps: 5, loadAdjustmentKg: 50, notes: 'Felt heavy' }],
}

describe('WorkoutHistory', () => {
  it('shows an empty state when nothing has been completed', async () => {
    createRepository()
    await seedWorkout({ id: 'active-only', name: 'Unfinished', startedAt: '2025-03-01T10:00:00.000Z', exercises: [] })
    const onStartWorkout = vi.fn()
    render(<WorkoutHistory repository={repository} onStartWorkout={onStartWorkout} />)

    expect(await screen.findByText(/no completed workouts yet/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /start a workout/i }))
    expect(onStartWorkout).toHaveBeenCalledOnce()
  })

  it('lists completed workouts newest first and excludes in-progress ones', async () => {
    createRepository()
    await seedWorkout({ id: 'older', name: 'Leg day', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T11:05:00.000Z', exercises: [benchPress] })
    await seedWorkout({
      id: 'newer', startedAt: '2025-03-05T10:00:00.000Z', completedAt: '2025-03-05T10:45:00.000Z',
      exercises: [{ id: 'plank', name: 'Plank', mode: 'time', sets: [{ durationSeconds: 60 }, { durationSeconds: 45 }] }],
    })
    await seedWorkout({ id: 'active', name: 'Unfinished session', startedAt: '2025-03-09T10:00:00.000Z', exercises: [] })

    render(<WorkoutHistory repository={repository} />)

    expect(await screen.findByRole('heading', { level: 1, name: /history/i })).toBeTruthy()
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    // Older unnamed workouts are titled from their local start time.
    expect(within(items[0]).getByText(autoWorkoutName(new Date('2025-03-05T10:00:00.000Z')))).toBeTruthy()
    expect(within(items[0]).getByText(/45 min/)).toBeTruthy()
    expect(within(items[0]).getByText(/1 exercise\b/)).toBeTruthy()
    expect(within(items[0]).getByText(/2 sets/)).toBeTruthy()
    expect(within(items[0]).getByText(/Plank/)).toBeTruthy()
    expect(within(items[1]).getByText('Leg day')).toBeTruthy()
    expect(within(items[1]).getByText(/1:05 h/)).toBeTruthy()
    expect(within(items[1]).getByText(/3 sets/)).toBeTruthy()
    expect(screen.queryByText(/unfinished session/i)).toBeNull()
  })

  it('shows an alert when history cannot be loaded', async () => {
    createRepository()
    vi.spyOn(repository, 'listCompletedWorkoutSummaries').mockRejectedValue(new Error('boom'))
    render(<WorkoutHistory repository={repository} />)

    expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i)
  })

  it('shows workout detail with signed loads in the preferred unit', async () => {
    createRepository()
    await repository.saveLoadUnit('lb' satisfies LoadUnit)
    await seedWorkout({
      id: 'w1', name: 'Pull day', notes: 'Slept badly', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z',
      exercises: [{
        id: 'pullup', name: 'Pull-up', mode: 'reps-load',
        sets: [
          { reps: 5, loadAdjustmentKg: toKilograms(10, 'lb') },
          { reps: 8, loadAdjustmentKg: toKilograms(-20, 'lb'), restSecondsAfter: 120, notes: 'Band assisted' },
        ],
      }],
    })
    render(<WorkoutHistory repository={repository} />)

    fireEvent.click(await screen.findByRole('button', { name: /pull day/i }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Pull day' })).toBeTruthy()
    expect(screen.getByText('+10 lb')).toBeTruthy()
    expect(screen.getByText('−20 lb')).toBeTruthy()
    expect(screen.getByText('5 reps')).toBeTruthy()
    expect(screen.getByText(/rest 2:00/i)).toBeTruthy()
    expect(screen.getByText('Band assisted')).toBeTruthy()
    expect(screen.getByText('Slept badly')).toBeTruthy()
    expect(screen.getByText(/30 min/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /back to history/i }))
    expect(await screen.findByRole('heading', { level: 1, name: /history/i })).toBeTruthy()
  })

  it('opens a workout directly from initialWorkoutId', async () => {
    createRepository()
    await seedWorkout({ id: 'direct', name: 'Direct', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="direct" />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Direct' })).toBeTruthy()
  })

  it('reports a missing workout without crashing', async () => {
    createRepository()
    render(<WorkoutHistory repository={repository} initialWorkoutId="missing" />)

    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be found/i)
  })

  it('edits and persists a set, refreshing the view', async () => {
    createRepository()
    const [{ setIds }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /edit set 1 of bench press/i }))
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText(/load adjustment \(kg\)/i), { target: { value: '-15' } })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Easier' } })
    fireEvent.click(screen.getByRole('button', { name: /save set/i }))

    expect(await screen.findByText('12 reps')).toBeTruthy()
    expect(screen.getByText('−15 kg')).toBeTruthy()
    const saved = (await repository.listSets((await repository.listWorkoutExercises('w1'))[0].id)).find((set) => set.id === setIds[0])
    expect(saved).toMatchObject({ reps: 12, loadAdjustmentKg: -15, notes: 'Easier', restSecondsAfter: 90 })
  })

  it('shows a rounded load in pounds and keeps the exact kilograms when only reps change', async () => {
    createRepository()
    await repository.saveLoadUnit('lb')
    const [{ entryId }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [{ ...benchPress, sets: [{ reps: 8, loadAdjustmentKg: 20 }] }] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /edit set 1 of bench press/i }))
    expect(screen.getByLabelText(/load adjustment \(lb\)/i)).toHaveValue(44.09)
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: /save set/i }))

    expect(await screen.findByText('9 reps')).toBeTruthy()
    expect((await repository.listSets(entryId))[0].loadAdjustmentKg).toBe(20)
  })
  it('shows an inline error and saves nothing for an invalid set edit', async () => {
    createRepository()
    const [{ setIds }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /edit set 1 of bench press/i }))
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /save set/i }))

    expect((await screen.findByRole('alert')).textContent).toMatch(/rep count greater than zero/i)
    expect(screen.getByLabelText('Reps')).toBeTruthy()
    const stored = (await repository.listSets((await repository.listWorkoutExercises('w1'))[0].id)).find((set) => set.id === setIds[0])
    expect(stored?.reps).toBe(8)
  })

  it('deletes a set and renumbers the remaining sets', async () => {
    createRepository()
    const [{ entryId, setIds }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /delete set 2 of bench press/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /delete set 2 of bench press/i })).getByRole('button', { name: 'Delete set' }))

    await waitFor(() => expect(screen.queryByText('6 reps')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    const remaining = await repository.listSets(entryId)
    expect(remaining.map((set) => [set.id, set.order])).toEqual([[setIds[0], 0], [setIds[2], 1]])
    expect(screen.getByRole('button', { name: /delete set 2 of bench press/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /delete set 3 of bench press/i })).toBeNull()
  })

  it('refreshes the view and shows an alert when deleting a set fails part-way', async () => {
    createRepository()
    const [{ entryId, setIds }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    vi.spyOn(repository, 'deleteSetAndRenumber').mockImplementation(async (id) => {
      await repository.deleteSet(id)
      throw new Error('Renumbering failed.')
    })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /delete set 2 of bench press/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /delete set 2 of bench press/i })).getByRole('button', { name: 'Delete set' }))

    await waitFor(() => expect(screen.queryByText('6 reps')).toBeNull())
    expect(screen.getByRole('alert')).toHaveTextContent('Could not delete this set. Please try again.')
    expect((await repository.listSets(entryId)).map((set) => set.id)).toEqual([setIds[0], setIds[2]])
  })
  it('keeps the set when deletion is not confirmed', async () => {
    createRepository()
    const [{ entryId }] = await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    const trigger = await screen.findByRole('button', { name: /delete set 1 of bench press/i })
    fireEvent.click(trigger)
    fireEvent.click(within(await screen.findByRole('dialog', { name: /delete set 1 of bench press/i })).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await repository.listSets(entryId)).toHaveLength(3)
  })

  it('edits workout name and notes', async () => {
    createRepository()
    await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} initialWorkoutId="w1" />)

    fireEvent.click(await screen.findByRole('button', { name: /edit workout details/i }))
    fireEvent.change(screen.getByLabelText('Workout name'), { target: { value: 'Heavy push' } })
    fireEvent.change(screen.getByLabelText('Workout notes'), { target: { value: 'New PR attempt' } })
    fireEvent.click(screen.getByRole('button', { name: /save details/i }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Heavy push' })).toBeTruthy()
    expect(screen.getByText('New PR attempt')).toBeTruthy()
    expect(await repository.getWorkout('w1')).toMatchObject({ name: 'Heavy push', notes: 'New PR attempt' })
  })

  it('deletes a whole workout after confirmation and returns to the list', async () => {
    createRepository()
    await seedWorkout({ id: 'w1', name: 'Push', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [benchPress] })
    render(<WorkoutHistory repository={repository} />)

    fireEvent.click(await screen.findByRole('button', { name: /push/i }))
    fireEvent.click(await screen.findByRole('button', { name: /delete workout/i }))
    const dialog = await screen.findByRole('dialog', { name: /delete .push./i })
    expect(dialog).toHaveAccessibleDescription(/cannot be undone/i)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete workout' }))

    expect(await screen.findByText(/no completed workouts yet/i)).toBeTruthy()
    expect(await repository.listWorkouts()).toHaveLength(0)
  })

  it('shows exercise history for a renamed and archived exercise using snapshots', async () => {
    createRepository()
    const exercise = { id: 'ohp', name: 'Overhead press', mode: 'reps-load' as const }
    await seedWorkout({ id: 'old', name: 'Shoulders A', startedAt: '2025-02-01T10:00:00.000Z', completedAt: '2025-02-01T10:30:00.000Z', exercises: [{ ...exercise, sets: [{ reps: 10, loadAdjustmentKg: 20 }] }] })
    await seedWorkout({ id: 'new', name: 'Shoulders B', startedAt: '2025-03-01T10:00:00.000Z', completedAt: '2025-03-01T10:30:00.000Z', exercises: [{ ...exercise, sets: [{ reps: 6, loadAdjustmentKg: 30 }, { reps: 4, loadAdjustmentKg: 32.5 }] }] })
    const stamp = '2025-04-01T00:00:00.000Z'
    await repository.saveExercise({ id: 'ohp', name: 'Strict press', measurementMode: 'reps-load', archived: true, createdAt: stamp, updatedAt: stamp })
    render(<WorkoutHistory repository={repository} initialWorkoutId="new" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Overhead press' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Overhead press' })).toBeTruthy()
    const bests = await screen.findByRole('region', { name: /logged bests/i })
    expect(within(bests).getByText('10 reps')).toBeTruthy()
    expect(within(bests).getByText('+32.5 kg')).toBeTruthy()
    expect(within(bests).getByText('3')).toBeTruthy()
    const sessions = screen.getAllByRole('listitem').filter((item) => item.matches('.history-session'))
    expect(sessions).toHaveLength(2)
    expect(within(sessions[0]).getByText('Shoulders B')).toBeTruthy()
    expect(within(sessions[0]).getByText('+30 kg')).toBeTruthy()
    expect(within(sessions[1]).getByText('Shoulders A')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /back to workout/i }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Shoulders B' })).toBeTruthy()
  })
})
