import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  if (!databaseName) return
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function renderLogger() {
  databaseName = `workout-ui-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  return mountLogger()
}

async function mountLogger() {
  const { WorkoutLogger } = await import('./WorkoutLogger')
  return render(<WorkoutLogger repository={repository} onExit={() => undefined} />)
}

async function startSession() {
  const button = await screen.findByRole('button', { name: /start workout/i })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  await screen.findByRole('heading', { name: /let’s get to it/i })
}

describe('WorkoutLogger', () => {
  it('starts a named session, records a load-adjusted set, and can resume after remount', async () => {
    const { unmount } = await renderLogger()
    fireEvent.change(await screen.findByLabelText(/workout name/i), { target: { value: 'Monday strength' } })
    await startSession()

    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), {
      target: { value: 'starter-barbell-bench-press' },
    })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    const reps = await screen.findByLabelText(/barbell bench press reps/i)
    fireEvent.change(reps, { target: { value: '8' } })
    fireEvent.change(screen.getByLabelText(/barbell bench press load adjustment/i), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))

    expect(await screen.findByText('+45 kg')).toBeTruthy()
    expect(await repository.listWorkouts()).toHaveLength(1)
    const savedWorkout = (await repository.listWorkouts())[0]
    expect(savedWorkout.name).toBe('Monday strength')
    expect(await repository.listSets((await repository.listWorkoutExercises(savedWorkout.id))[0].id)).toHaveLength(1)

    unmount()
    await mountLogger()
    expect(await screen.findByText('In progress')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: /let’s get to it/i })).toBeTruthy()
    expect(screen.getByText('+45 kg')).toBeTruthy()
    expect(await repository.listWorkouts()).toHaveLength(1)
  })

  it('rejects an oversized default rest and restores the last saved value', async () => {
    await renderLogger()
    await startSession()
    const input = screen.getByRole('spinbutton', { name: 'Default rest seconds' })
    fireEvent.change(input, { target: { value: '75' } })
    fireEvent.blur(input)
    expect(await screen.findByText('Default rest saved.')).toBeInTheDocument()

    fireEvent.change(input, { target: { value: '90000' } })
    expect(input).toHaveValue(90_000)
    fireEvent.blur(input)

    expect(screen.getByRole('status')).toHaveTextContent('Default rest must be a whole number of seconds from 0 to 3600.')
    expect((await repository.getPreferences()).defaultRestSeconds).toBe(75)
    expect(input).toHaveValue(75)
    expect(input).toHaveAttribute('max', '3600')
  })

  it('shows actionable validation and does not store an incomplete set', async () => {
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), {
      target: { value: 'starter-bodyweight-squat' },
    })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    await screen.findByLabelText(/bodyweight squat reps/i)
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/rep count greater than zero/i))
    const workout = (await repository.listWorkouts())[0]
    const entry = (await repository.listWorkoutExercises(workout.id))[0]
    expect(await repository.listSets(entry.id)).toEqual([])
  })

  it('adds repeated sets in one exercise section instead of adding duplicate exercise sections', async () => {
    await renderLogger()
    await startSession()
    const selector = screen.getByRole('combobox', { name: /choose an exercise/i })
    fireEvent.change(selector, { target: { value: 'starter-bodyweight-squat' } })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))

    const reps = await screen.findByLabelText(/bodyweight squat reps/i)
    fireEvent.change(reps, { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    await waitFor(async () => {
      const workoutId = (await repository.listWorkouts())[0].id
      const section = (await repository.listWorkoutExercises(workoutId))[0]
      expect(await repository.listSets(section.id)).toHaveLength(1)
    })

    expect(screen.queryByRole('option', { name: /bodyweight squat/i })).toBeNull()
    expect(screen.getByRole('button', { name: /add set 2/i })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/bodyweight squat reps/i), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 2/i }))

    const workout = (await repository.listWorkouts())[0]
    const sections = await repository.listWorkoutExercises(workout.id)
    expect(sections).toHaveLength(1)
    await waitFor(async () => expect(await repository.listSets(sections[0].id)).toHaveLength(2))
    expect((await repository.listSets(sections[0].id)).map((set) => set.reps)).toEqual([12, 10])
  })

  it('lets a set be saved immediately after adding an exercise while history is still loading', async () => {
    await renderLogger()
    await startSession()
    let releaseHistory: () => void = () => undefined
    const historyGate = new Promise<void>((resolve) => { releaseHistory = resolve })
    const recent = repository.getRecentSetForExercise.bind(repository)
    const bests = repository.getExercisePersonalBests.bind(repository)
    vi.spyOn(repository, 'getRecentSetForExercise').mockImplementation(async (id) => { await historyGate; return recent(id) })
    vi.spyOn(repository, 'getExercisePersonalBests').mockImplementation(async (id) => { await historyGate; return bests(id) })

    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), { target: { value: 'starter-bodyweight-squat' } })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    const reps = await screen.findByLabelText(/bodyweight squat reps/i)
    await waitFor(() => expect(screen.getByRole('button', { name: /add set 1/i })).toBeEnabled())
    fireEvent.change(reps, { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))

    await waitFor(async () => {
      const workoutId = (await repository.listWorkouts())[0].id
      const section = (await repository.listWorkoutExercises(workoutId))[0]
      expect(await repository.listSets(section.id)).toHaveLength(1)
    })
    releaseHistory()
    expect(await screen.findByRole('button', { name: /add set 2/i })).toBeTruthy()
  })

  it('can start a workout when crypto.randomUUID is unavailable on a local HTTP origin', async () => {
    await renderLogger()
    vi.stubGlobal('crypto', {
      getRandomValues<T extends ArrayBufferView>(array: T): T {
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(0x24)
        return array
      },
    })
    await startSession()

    expect(await repository.listWorkouts()).toHaveLength(1)
    expect((await repository.getActiveWorkout())?.id).toMatch(/^[0-9a-f-]{36}$/i)
    vi.unstubAllGlobals()
  })

  it('starts a saved template and pre-fills its next prescribed timed set', async () => {
    await renderLogger()
    await waitFor(async () => expect((await repository.listExercises()).length).toBeGreaterThan(0))
    const plank = (await repository.listExercises()).find(({ id }) => id === 'starter-plank')!
    const stamp = new Date().toISOString()
    await repository.saveTemplate({
      id: 'template-planks',
      name: 'Core routine',
      createdAt: stamp,
      updatedAt: stamp,
      exercises: [{
        id: 'template-exercise-plank',
        exerciseId: plank.id,
        order: 0,
        exerciseNameSnapshot: plank.name,
        measurementModeSnapshot: 'time',
        defaultRestSeconds: 90,
        targetSets: [
          { durationSeconds: 45, restSecondsAfter: 90 },
          { durationSeconds: 60, restSecondsAfter: 150 },
        ],
      }],
    })
    cleanup()
    await mountLogger()

    fireEvent.change(await screen.findByRole('combobox', { name: /choose workout template/i }), { target: { value: 'template-planks' } })
    fireEvent.click(screen.getByRole('button', { name: /start from template/i }))

    expect(await screen.findByLabelText(/plank seconds/i)).toHaveProperty('value', '45')
    expect(await screen.findByText(/template targets: 2 sets/i)).toBeTruthy()
    expect((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].defaultRestSeconds).toBe(90)
  })

  it('records stopwatch time and uses a per-set rest override instead of the default', async () => {
    let fakeNow = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), { target: { value: 'starter-plank' } })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    const duration = await screen.findByLabelText(/plank seconds/i)

    fireEvent.click(screen.getByRole('button', { name: /start stopwatch/i }))
    fakeNow += 3_400
    fireEvent.click(screen.getByRole('button', { name: /stop & use time/i }))
    expect((duration as HTMLInputElement).value).toBe('3')

    fireEvent.change(screen.getByLabelText(/default rest seconds/i), { target: { value: '90' } })
    fireEvent.blur(screen.getByLabelText(/default rest seconds/i))
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    await waitFor(async () => {
      const workoutId = (await repository.listWorkouts())[0].id
      const section = (await repository.listWorkoutExercises(workoutId))[0]
      expect((await repository.listSets(section.id))[0]?.restSecondsAfter).toBe(90)
    })

    fireEvent.change(await screen.findByLabelText(/plank seconds/i), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/plank rest after seconds/i), { target: { value: '150' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 2/i }))
    await waitFor(async () => {
      const workoutId = (await repository.listWorkouts())[0].id
      const section = (await repository.listWorkoutExercises(workoutId))[0]
      expect((await repository.listSets(section.id))[1]?.restSecondsAfter).toBe(150)
    })

    const workout = (await repository.listWorkouts())[0]
    const entry = (await repository.listWorkoutExercises(workout.id))[0]
    const sets = await repository.listSets(entry.id)
    expect(sets.map(({ durationSeconds, restSecondsAfter }) => [durationSeconds, restSecondsAfter])).toEqual([[3, 90], [4, 150]])
  })

  it('offers previous set values only after the user requests prefill', async () => {
    await renderLogger()
    await waitFor(async () => expect((await repository.listExercises()).length).toBeGreaterThan(0))
    const bench = (await repository.listExercises()).find(({ id }) => id === 'starter-barbell-bench-press')!
    const previousWorkout = await repository.startOrResumeWorkout('Previous')
    const previousExercise = await repository.addExerciseToWorkout({ workoutId: previousWorkout.id, exerciseId: bench.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: previousExercise.id, order: 0, reps: 5, loadAdjustmentKg: 20 })
    await repository.completeWorkout(previousWorkout.id)

    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), { target: { value: bench.id } })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))

    const reps = await screen.findByLabelText(/barbell bench press reps/i) as HTMLInputElement
    expect(reps.value).toBe('')
    fireEvent.click(await screen.findByRole('button', { name: /use last set values/i }))
    expect(reps.value).toBe('5')
    expect((screen.getByLabelText(/barbell bench press load adjustment/i) as HTMLInputElement).value).toBe('20')
    expect(await repository.listSets((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].id)).toEqual([])
  })

  it('starts from a saved template and pre-fills its next prescribed set', async () => {
    await renderLogger()
    await waitFor(async () => expect((await repository.listExercises()).length).toBeGreaterThan(0))
    const plank = (await repository.listExercises()).find(({ id }) => id === 'starter-plank')!
    const stamp = new Date().toISOString()
    await repository.saveTemplate({
      id: 'template-planks',
      name: 'Core routine',
      createdAt: stamp,
      updatedAt: stamp,
      exercises: [{
        id: 'template-exercise-plank',
        exerciseId: plank.id,
        order: 0,
        exerciseNameSnapshot: plank.name,
        measurementModeSnapshot: 'time',
        defaultRestSeconds: 90,
        targetSets: [
          { durationSeconds: 45, restSecondsAfter: 90 },
          { durationSeconds: 60, restSecondsAfter: 150 },
        ],
      }],
    })
    cleanup()
    await mountLogger()

    fireEvent.change(await screen.findByRole('combobox', { name: /choose workout template/i }), { target: { value: 'template-planks' } })
    fireEvent.click(screen.getByRole('button', { name: /start from template/i }))

    expect(await screen.findByLabelText(/plank seconds/i)).toHaveProperty('value', '45')
    expect(await screen.findByText(/template targets: 2 sets/i)).toBeTruthy()
    expect((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].defaultRestSeconds).toBe(90)
  })

  it('captures time with the stopwatch and runs rest defaults with per-set overrides', async () => {
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), { target: { value: 'starter-plank' } })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    const duration = await screen.findByLabelText(/plank seconds/i)

    let fakeNow = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    fireEvent.click(screen.getByRole('button', { name: /start stopwatch/i }))
    fakeNow += 3_400
    fireEvent.click(screen.getByRole('button', { name: /stop & use time/i }))
    expect((duration as HTMLInputElement).value).toBe('3')

    const restOverride = screen.getByLabelText(/plank rest after seconds/i)
    fireEvent.change(restOverride, { target: { value: '90' } })
    expect((restOverride as HTMLInputElement).value).toBe('90')
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    await waitFor(async () => {
      const currentWorkout = (await repository.listWorkouts())[0]
      const currentEntry = (await repository.listWorkoutExercises(currentWorkout.id))[0]
      expect((await repository.listSets(currentEntry.id))[0]?.restSecondsAfter).toBe(90)
    })

    fireEvent.change(await screen.findByLabelText(/plank seconds/i), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/plank rest after seconds/i), { target: { value: '150' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 2/i }))
    await waitFor(async () => {
      const currentWorkout = (await repository.listWorkouts())[0]
      const currentEntry = (await repository.listWorkoutExercises(currentWorkout.id))[0]
      expect((await repository.listSets(currentEntry.id))[1]?.restSecondsAfter).toBe(150)
    })

    const workout = (await repository.listWorkouts())[0]
    const entry = (await repository.listWorkoutExercises(workout.id))[0]
    const sets = await repository.listSets(entry.id)
    expect(sets.map(({ durationSeconds, restSecondsAfter }) => [durationSeconds, restSecondsAfter])).toEqual([[3, 90], [4, 150]])
  })

  it('requires a set for every included exercise before completion', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), {
      target: { value: 'starter-bodyweight-squat' },
    })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    await screen.findByLabelText(/bodyweight squat reps/i)
    fireEvent.click(await screen.findByRole('button', { name: /finish workout/i }))

    expect(await screen.findByRole('status')).toHaveTextContent(/record at least one set/i)
    expect(confirm).not.toHaveBeenCalled()
    expect((await repository.listWorkouts())[0].completedAt).toBeUndefined()
  })

  it('finishes a workout after its set is explicitly saved', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByRole('combobox', { name: /choose an exercise/i }), {
      target: { value: 'starter-bodyweight-squat' },
    })
    fireEvent.click(screen.getByRole('button', { name: /add exercise section/i }))
    fireEvent.change(await screen.findByLabelText(/bodyweight squat reps/i), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    const workoutId = (await repository.listWorkouts())[0].id
    const workoutExercise = (await repository.listWorkoutExercises(workoutId))[0]
    await waitFor(async () => expect(await repository.listSets(workoutExercise.id)).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: /finish workout/i }))

    await waitFor(async () => expect((await repository.listWorkouts())[0].completedAt).toBeTruthy())
    expect(await screen.findByText('Completed')).toBeTruthy()
  })
})
