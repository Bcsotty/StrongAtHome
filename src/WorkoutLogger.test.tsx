import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

async function mountLogger(onExit: () => void = () => undefined) {
  const { WorkoutLogger } = await import('./WorkoutLogger')
  return render(<WorkoutLogger repository={repository} onExit={onExit} />)
}

// Set inputs are named by their visible label ("Reps", "Duration (sec)", ...); the exercise is
// announced by the fieldset legend, e.g. "Plank — new set".
const fieldLabels = {
  reps: /^reps/i,
  seconds: /^duration/i,
  load: /^load/i,
  rest: /^rest after/i,
  notes: /^notes/i,
}
const newSetGroup = (exercise: string) => screen.getByRole('group', { name: new RegExp(`^${exercise} — new set$`, 'i') })
const getField = (exercise: string, label: RegExp) => within(newSetGroup(exercise)).getByLabelText(label)
const findField = async (exercise: string, label: RegExp) => {
  await screen.findByRole('group', { name: new RegExp(`^${exercise} — new set$`, 'i') })
  return getField(exercise, label)
}

// Workouts are started from the Home dashboard, so the logger only ever opens an existing one.
async function startSession() {
  await repository.startOrResumeWorkout()
  cleanup()
  await mountLogger()
  await screen.findByRole('heading', { name: /let’s get to it/i })
}

// Adds an exercise through the "Add exercises" picker, by catalog ID.
async function addExercise(id: string) {
  const name = (await repository.listExercises()).find((exercise) => exercise.id === id)!.name
  fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
  const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
  fireEvent.click(await within(picker).findByRole('checkbox', { name }))
  fireEvent.click(within(picker).getByRole('button', { name: /^Add \(1\)$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add exercises' })).toBeNull())
}

describe('WorkoutLogger', () => {
  it('records a load-adjusted set, keeps an edited workout name, and can resume after remount', async () => {
    await renderLogger()
    await startSession()
    fireEvent.change(screen.getByLabelText(/workout name/i), { target: { value: 'Monday strength' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(async () => expect((await repository.listWorkouts())[0].name).toBe('Monday strength'))

    await addExercise('starter-barbell-bench-press')
    const reps = await findField('Barbell bench press', fieldLabels.reps)
    fireEvent.change(reps, { target: { value: '8' } })
    fireEvent.change(getField('Barbell bench press', fieldLabels.load), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))

    expect(await screen.findByText('+45 kg')).toBeTruthy()
    expect(await repository.listWorkouts()).toHaveLength(1)
    const savedWorkout = (await repository.listWorkouts())[0]
    expect(savedWorkout.name).toBe('Monday strength')
    expect(await repository.listSets((await repository.listWorkoutExercises(savedWorkout.id))[0].id)).toHaveLength(1)

    cleanup()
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
    await addExercise('starter-bodyweight-squat')
    await findField('Bodyweight squat', fieldLabels.reps)
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/rep count greater than zero/i))
    const workout = (await repository.listWorkouts())[0]
    const entry = (await repository.listWorkoutExercises(workout.id))[0]
    expect(await repository.listSets(entry.id)).toEqual([])
  })

  it('adds repeated sets in one exercise section instead of adding duplicate exercise sections', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')

    const reps = await findField('Bodyweight squat', fieldLabels.reps)
    fireEvent.change(reps, { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    await waitFor(async () => {
      const workoutId = (await repository.listWorkouts())[0].id
      const section = (await repository.listWorkoutExercises(workoutId))[0]
      expect(await repository.listSets(section.id)).toHaveLength(1)
    })

    expect(screen.getByRole('button', { name: /add set 2/i })).toBeTruthy()
    fireEvent.change(getField('Bodyweight squat', fieldLabels.reps), { target: { value: '10' } })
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

    await addExercise('starter-bodyweight-squat')
    const reps = await findField('Bodyweight squat', fieldLabels.reps)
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
    await repository.startWorkoutFromTemplate('template-planks')
    cleanup()
    await mountLogger()

    expect(await findField('Plank', fieldLabels.seconds)).toHaveProperty('value', '45')
    expect(await screen.findByText(/template targets: 2 sets/i)).toBeTruthy()
    expect((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].defaultRestSeconds).toBe(90)
  })

  it('records stopwatch time and uses a per-set rest override instead of the default', async () => {
    let fakeNow = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    await renderLogger()
    await startSession()
    await addExercise('starter-plank')
    const duration = await findField('Plank', fieldLabels.seconds)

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

    fireEvent.change(await findField('Plank', fieldLabels.seconds), { target: { value: '4' } })
    fireEvent.change(getField('Plank', fieldLabels.rest), { target: { value: '150' } })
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
    await addExercise(bench.id)

    const reps = await findField('Barbell bench press', fieldLabels.reps) as HTMLInputElement
    expect(reps.value).toBe('')
    fireEvent.click(await screen.findByRole('button', { name: /use last set values/i }))
    expect(reps.value).toBe('5')
    expect((getField('Barbell bench press', fieldLabels.load) as HTMLInputElement).value).toBe('20')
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
    await repository.startWorkoutFromTemplate('template-planks')
    cleanup()
    await mountLogger()

    expect(await findField('Plank', fieldLabels.seconds)).toHaveProperty('value', '45')
    expect(await screen.findByText(/template targets: 2 sets/i)).toBeTruthy()
    expect((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].defaultRestSeconds).toBe(90)
  })

  it('captures time with the stopwatch and runs rest defaults with per-set overrides', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-plank')
    const duration = await findField('Plank', fieldLabels.seconds)

    let fakeNow = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    fireEvent.click(screen.getByRole('button', { name: /start stopwatch/i }))
    fakeNow += 3_400
    fireEvent.click(screen.getByRole('button', { name: /stop & use time/i }))
    expect((duration as HTMLInputElement).value).toBe('3')

    const restOverride = getField('Plank', fieldLabels.rest)
    fireEvent.change(restOverride, { target: { value: '90' } })
    expect((restOverride as HTMLInputElement).value).toBe('90')
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    await waitFor(async () => {
      const currentWorkout = (await repository.listWorkouts())[0]
      const currentEntry = (await repository.listWorkoutExercises(currentWorkout.id))[0]
      expect((await repository.listSets(currentEntry.id))[0]?.restSecondsAfter).toBe(90)
    })

    fireEvent.change(await findField('Plank', fieldLabels.seconds), { target: { value: '4' } })
    fireEvent.change(getField('Plank', fieldLabels.rest), { target: { value: '150' } })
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
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    await findField('Bodyweight squat', fieldLabels.reps)
    fireEvent.click(await screen.findByRole('button', { name: /finish workout/i }))

    expect(await screen.findByRole('status')).toHaveTextContent(/record at least one set/i)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await repository.listWorkouts())[0].completedAt).toBeUndefined()
  })

  it('finishes a workout after its set is explicitly saved', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    fireEvent.change(await findField('Bodyweight squat', fieldLabels.reps), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    const workoutId = (await repository.listWorkouts())[0].id
    const workoutExercise = (await repository.listWorkoutExercises(workoutId))[0]
    await waitFor(async () => expect(await repository.listSets(workoutExercise.id)).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: /finish workout/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /finish this workout/i })).getByRole('button', { name: 'Finish workout' }))

    await waitFor(async () => expect((await repository.listWorkouts())[0].completedAt).toBeTruthy())
    expect(await screen.findByText('Completed')).toBeTruthy()
  })


  async function logSquatSet(reps: string) {
    fireEvent.change(await findField('Bodyweight squat', fieldLabels.reps), { target: { value: reps } })
    fireEvent.click(screen.getByRole('button', { name: /add set \d+/i }))
  }

  it('names set inputs by their visible label and groups them under the exercise', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-barbell-bench-press')
    const group = await screen.findByRole('group', { name: 'Barbell bench press — new set' })

    for (const visible of ['Reps', 'Load (kg)', 'Rest after (sec)', 'Notes']) {
      const input = within(group).getByLabelText(new RegExp(`^${visible.replace(/[()]/g, '\\$&')}`))
      expect(input.closest('label')).toHaveTextContent(visible)
      expect(input).not.toHaveAttribute('aria-label')
    }
    expect(within(group).getByRole('spinbutton', { name: 'Reps' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Reorder Barbell bench press' })).toBeTruthy()
  })

  it('keeps the visible label in the accessible name of timed-set and edit-set fields', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-plank')
    expect(await findField('Plank', fieldLabels.seconds)).toHaveAccessibleName('Duration (sec)')

    fireEvent.change(getField('Plank', fieldLabels.seconds), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
    fireEvent.click(await screen.findByRole('button', { name: /edit set 1/i }))

    const editGroup = await screen.findByRole('group', { name: 'Edit set 1 of Plank' })
    expect(within(editGroup).getByLabelText(/^seconds/i)).toHaveAccessibleName('Seconds')
    expect(within(editGroup).getByLabelText(/^rest after/i)).toHaveAccessibleName('Rest after (sec)')
    fireEvent.change(within(editGroup).getByLabelText(/^seconds/i), { target: { value: '45' } })
    fireEvent.click(within(editGroup).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('45')).toBeTruthy()
  })

  it('removes a set only after the in-app dialog is confirmed', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    await logSquatSet('10')
    const entryId = async () => (await repository.listWorkoutExercises((await repository.listWorkouts())[0].id))[0].id
    await waitFor(async () => expect(await repository.listSets(await entryId())).toHaveLength(1))

    fireEvent.click(await screen.findByRole('button', { name: /delete set 1/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /remove this set/i })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await repository.listSets(await entryId())).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: /delete set 1/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /remove this set/i })).getByRole('button', { name: 'Remove set' }))
    await waitFor(async () => expect(await repository.listSets(await entryId())).toHaveLength(0))
  })

  it('removes an exercise only after the in-app dialog is confirmed', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    await findField('Bodyweight squat', fieldLabels.reps)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bodyweight squat' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /remove bodyweight squat/i })).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('group', { name: /bodyweight squat — new set/i })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bodyweight squat' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /remove bodyweight squat/i })).getByRole('button', { name: 'Remove exercise' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: /bodyweight squat — new set/i })).toBeNull())
  })

  it('finishing a workout can be cancelled from the dialog', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    await logSquatSet('10')
    await waitFor(() => expect(screen.getByRole('button', { name: /add set 2/i })).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: /finish workout/i }))
    const dialog = await screen.findByRole('dialog', { name: /finish this workout/i })
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await repository.listWorkouts())[0].completedAt).toBeUndefined()
  })

  it('saves a workout as a template using the in-app name prompt', async () => {
    await renderLogger()
    await startSession()
    await addExercise('starter-bodyweight-squat')
    await logSquatSet('10')
    await waitFor(() => expect(screen.getByRole('button', { name: /add set 2/i })).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: /save workout as template/i }))
    const dialog = await screen.findByRole('dialog', { name: /save as template/i })
    fireEvent.change(within(dialog).getByLabelText('Template name'), { target: { value: 'Leg day' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save template' }))

    await waitFor(async () => expect((await repository.listTemplates()).map((template) => template.name)).toEqual(['Leg day']))
    expect(await screen.findByText(/template .leg day. saved/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /save workout as template/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /save as template/i })).getByRole('button', { name: 'Cancel' }))
    expect(await repository.listTemplates()).toHaveLength(1)
  })

  describe('exercise picker (UAT-5)', () => {
    it('replaces the exercise dropdown and "Add exercise section" with one "Add exercises" button', async () => {
      await renderLogger()
      await startSession()

      expect(screen.getByRole('button', { name: 'Add exercises' })).toBeEnabled()
      expect(screen.queryByRole('combobox', { name: /choose an exercise/i })).toBeNull()
      expect(screen.queryByRole('button', { name: /add exercise section/i })).toBeNull()
    })

    it('adds every selected exercise in selection order and reports how many', async () => {
      await renderLogger()
      await startSession()

      fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
      const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
      fireEvent.click(await within(picker).findByRole('checkbox', { name: 'Plank' }))
      fireEvent.click(within(picker).getByRole('checkbox', { name: 'Barbell bench press' }))
      fireEvent.click(within(picker).getByRole('button', { name: 'Add (2)' }))

      await screen.findByRole('group', { name: 'Plank — new set' })
      expect(screen.getByRole('group', { name: 'Barbell bench press — new set' })).toBeTruthy()
      expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Plank', 'Barbell bench press'])
      expect(screen.getByRole('status')).toHaveTextContent('2 exercises added.')
      const entries = await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id)
      expect(entries.map((entry) => [entry.exerciseNameSnapshot, entry.order])).toEqual([['Plank', 0], ['Barbell bench press', 1]])
    })

    it('keeps the first exercise when the second add fails', async () => {
      await renderLogger()
      await startSession()
      const realAdd = repository.addExerciseToWorkout.bind(repository)
      const add = vi.spyOn(repository, 'addExerciseToWorkout')
        .mockImplementationOnce(realAdd)
        .mockRejectedValueOnce(new Error('Could not write to IndexedDB.'))

      fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
      const picker = within(await screen.findByRole('dialog', { name: 'Add exercises' }))
      for (const name of ['Plank', 'Barbell bench press', 'Bodyweight squat']) {
        fireEvent.click(await picker.findByRole('checkbox', { name }))
      }
      fireEvent.click(picker.getByRole('button', { name: 'Add (3)' }))

      await screen.findByText('Added 1 of 3 exercises. Barbell bench press could not be added. Please try again.')
      expect(add.mock.calls.map(([input]) => input.exerciseId)).toEqual(['starter-plank', 'starter-barbell-bench-press'])
      expect(screen.getByRole('group', { name: 'Plank — new set' })).toBeVisible()
      const entries = await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id)
      expect(entries.map(({ exerciseNameSnapshot, order }) => [exerciseNameSnapshot, order])).toEqual([['Plank', 0]])
    })

    it('shows exercises already in the workout as disabled "Added"', async () => {
      await renderLogger()
      await startSession()
      await addExercise('starter-plank')

      fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
      const picker = await screen.findByRole('dialog', { name: 'Add exercises' })

      expect(await within(picker).findByRole('checkbox', { name: 'Plank' })).toBeDisabled()
      expect(within(picker).getAllByText('Added').length).toBeGreaterThan(0)
      expect(within(picker).getByRole('checkbox', { name: 'Barbell bench press' })).toBeEnabled()
    })

    // Holds the next repository write on a promise the test resolves, so the "adding" window is observable.
    function holdNextAdd() {
      const realAdd = repository.addExerciseToWorkout.bind(repository)
      let release = () => undefined as void
      const gate = new Promise<void>((resolve) => { release = resolve })
      vi.spyOn(repository, 'addExerciseToWorkout').mockImplementationOnce(async (input) => {
        await gate
        return realAdd(input)
      })
      return release
    }

    async function pickInPicker(name: string) {
      fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
      const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
      fireEvent.click(await within(picker).findByRole('checkbox', { name }))
      fireEvent.click(within(picker).getByRole('button', { name: /^Add \(1\)$/ }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add exercises' })).toBeNull())
    }

    it('reopens the picker while an add is still saving and shows the pending exercise as "Added"', async () => {
      await renderLogger()
      await startSession()
      const release = holdNextAdd()

      await pickInPicker('Plank')
      const button = screen.getByRole('button', { name: 'Add exercises' })
      expect(button).toBeEnabled()
      fireEvent.click(button)

      const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
      expect(await within(picker).findByRole('checkbox', { name: 'Plank' })).toBeDisabled()
      expect(within(picker).getByRole('checkbox', { name: 'Barbell bench press' })).toBeEnabled()

      release()
      await screen.findByRole('group', { name: 'Plank — new set' })
      expect(within(screen.getByRole('dialog', { name: 'Add exercises' })).getByRole('checkbox', { name: 'Plank' })).toBeDisabled()
    })

    it('lets sets be entered on an existing section while another exercise is being added', async () => {
      await renderLogger()
      await startSession()
      await addExercise('starter-bodyweight-squat')
      const release = holdNextAdd()

      await pickInPicker('Plank')
      fireEvent.change(await findField('Bodyweight squat', fieldLabels.reps), { target: { value: '10' } })
      const addSet = screen.getByRole('button', { name: /add set 1/i })
      expect(addSet).toBeEnabled()
      fireEvent.click(addSet)
      const loggedSets = await screen.findByRole('list', { name: 'Sets for Bodyweight squat' })
      expect(within(loggedSets).getAllByRole('listitem')).toHaveLength(1)
      expect(screen.queryByRole('group', { name: 'Plank — new set' })).toBeNull() // the add is still pending

      release()
      await screen.findByRole('group', { name: 'Plank — new set' })
    })

    it('adds nothing when the picker is closed without choosing', async () => {
      await renderLogger()
      await startSession()

      fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Add exercises' })).getByRole('button', { name: 'Close' }))

      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByRole('button', { name: 'Add exercises' })).toHaveFocus()
      expect(await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id)).toEqual([])
    })
  })

  describe('starting and naming (UAT-3)', () => {
    it('sends the user back Home instead of showing a start screen when no workout is active', async () => {
      await renderLogger()
      const onExit = vi.fn()
      cleanup()
      await mountLogger(onExit)

      await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1))
      expect(screen.queryByLabelText(/workout name/i)).toBeNull()
      expect(screen.queryByRole('button', { name: /^start workout$/i })).toBeNull()
      expect(await repository.listWorkouts()).toEqual([])
    })

    it('shows the auto-generated name in the editable workout name field', async () => {
      await renderLogger()
      const workout = await repository.startOrResumeWorkout(undefined, new Date(2026, 10, 29, 6, 30))
      cleanup()
      await mountLogger()

      expect(await screen.findByLabelText(/workout name/i)).toHaveValue('Early morning workout')
      expect(workout.name).toBe('Early morning workout')
    })
  })

  describe('in pounds', () => {
    async function seedLbSet() {
      databaseName = `workout-ui-${Date.now()}-${Math.random()}`
      repository = new WorkoutRepository(databaseName)
      await repository.ensureStarterExercises()
      await repository.saveLoadUnit('lb')
      const workout = await repository.startOrResumeWorkout()
      const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: 'starter-barbell-bench-press', order: 0 })
      const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5, loadAdjustmentKg: 20 })
      await mountLogger()
      return set
    }

    it('shows a stored load rounded to two decimals and keeps the exact kilograms when only reps are edited', async () => {
      const set = await seedLbSet()

      fireEvent.click(await screen.findByRole('button', { name: /edit set 1/i }))
      const editGroup = await screen.findByRole('group', { name: 'Edit set 1 of Barbell bench press' })
      expect(within(editGroup).getByLabelText(/^load/i)).toHaveValue(44.09)
      fireEvent.change(within(editGroup).getByLabelText(/^reps/i), { target: { value: '9' } })
      fireEvent.click(within(editGroup).getByRole('button', { name: 'Save' }))

      await waitFor(async () => expect((await repository.listSets(set.workoutExerciseId))[0].reps).toBe(9))
      expect((await repository.listSets(set.workoutExerciseId))[0].loadAdjustmentKg).toBe(20)
    })

    it('converts the load again when the edited load text changes', async () => {
      const set = await seedLbSet()

      fireEvent.click(await screen.findByRole('button', { name: /edit set 1/i }))
      const editGroup = await screen.findByRole('group', { name: 'Edit set 1 of Barbell bench press' })
      fireEvent.change(within(editGroup).getByLabelText(/^load/i), { target: { value: '50' } })
      fireEvent.click(within(editGroup).getByRole('button', { name: 'Save' }))

      await waitFor(async () => expect((await repository.listSets(set.workoutExerciseId))[0].loadAdjustmentKg).not.toBe(20))
      expect((await repository.listSets(set.workoutExerciseId))[0].loadAdjustmentKg).toBeCloseTo(22.679618, 5)
    })

    it('rounds a template prefill to two decimals', async () => {
      databaseName = `workout-ui-${Date.now()}-${Math.random()}`
      repository = new WorkoutRepository(databaseName)
      await repository.ensureStarterExercises()
      await repository.saveLoadUnit('lb')
      const stamp = new Date().toISOString()
      await repository.saveTemplate({
        id: 'template-bench', name: 'Bench', createdAt: stamp, updatedAt: stamp,
        exercises: [{
          id: 'template-exercise-bench', exerciseId: 'starter-barbell-bench-press', order: 0, exerciseNameSnapshot: 'Barbell bench press',
          measurementModeSnapshot: 'reps-load', targetSets: [{ reps: 5, loadAdjustmentKg: 20 }, { reps: 5, loadAdjustmentKg: 20 }],
        }],
      })
      await repository.startWorkoutFromTemplate('template-bench')
      await mountLogger()

      expect(await findField('Barbell bench press', fieldLabels.load)).toHaveValue(44.09)

      fireEvent.click(screen.getByRole('button', { name: /add set 1/i }))
      await waitFor(async () => expect((await repository.listSets((await repository.listWorkoutExercises((await repository.getActiveWorkout())!.id))[0].id))).toHaveLength(1))
      expect(await findField('Barbell bench press', fieldLabels.load)).toHaveValue(44.09)
    })
  })

  describe('deleting and reordering', () => {
    async function logSquatSets(count: number) {
      await renderLogger()
      await startSession()
      await addExercise('starter-bodyweight-squat')
      const entryId = async () => (await repository.listWorkoutExercises((await repository.listWorkouts())[0].id))[0].id
      for (let index = 0; index < count; index++) {
        await logSquatSet(String(10 + index))
        await waitFor(async () => expect(await repository.listSets(await entryId())).toHaveLength(index + 1))
        await screen.findByRole('button', { name: new RegExp(`add set ${index + 2}`, 'i') })
      }
      return entryId
    }

    const confirmDialog = async (name: RegExp, button: string) =>
      fireEvent.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: button }))

    it('renumbers the remaining sets when the middle one is deleted', async () => {
      const entryId = await logSquatSets(3)

      fireEvent.click(screen.getByRole('button', { name: /delete set 2/i }))
      await confirmDialog(/remove this set/i, 'Remove set')

      await waitFor(async () => expect(await repository.listSets(await entryId())).toHaveLength(2))
      expect((await repository.listSets(await entryId())).map(({ order, reps }) => [order, reps])).toEqual([[0, 10], [1, 12]])
      const list = screen.getByRole('list', { name: 'Sets for Bodyweight squat' })
      expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        expect.stringMatching(/^1.*10/), expect.stringMatching(/^2.*12/),
      ])
      expect(screen.getByRole('button', { name: /delete set 2/i })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /delete set 3/i })).toBeNull()
    })

    it('shows the failure reason when a set cannot be removed', async () => {
      await logSquatSets(1)
      vi.spyOn(repository, 'deleteSetAndRenumber').mockRejectedValue(new Error('Set could not be found.'))

      fireEvent.click(screen.getByRole('button', { name: /delete set 1/i }))
      await confirmDialog(/remove this set/i, 'Remove set')

      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set could not be found.'))
    })

    it('falls back to a fixed message when a set removal fails with a non-Error', async () => {
      await logSquatSets(1)
      vi.spyOn(repository, 'deleteSetAndRenumber').mockRejectedValue('nope')

      fireEvent.click(screen.getByRole('button', { name: /delete set 1/i }))
      await confirmDialog(/remove this set/i, 'Remove set')

      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Could not remove this set.'))
    })

    it('shows the failure reason when an exercise cannot be removed or moved', async () => {
      await renderLogger()
      await startSession()
      await addExercise('starter-bodyweight-squat')
      await findField('Bodyweight squat', fieldLabels.reps)
      await addExercise('starter-plank')
      await findField('Plank', fieldLabels.seconds)

      vi.spyOn(repository, 'reorderWorkoutExercises').mockRejectedValueOnce(new Error('Reorder was rejected.'))
      fireEvent.click(screen.getByRole('button', { name: 'Move Bodyweight squat down' }))
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Reorder was rejected.'))

      vi.spyOn(repository, 'removeWorkoutExercise').mockRejectedValueOnce(new Error('Remove was rejected.'))
      fireEvent.click(screen.getByRole('button', { name: 'Remove Plank' }))
      await confirmDialog(/remove plank/i, 'Remove exercise')
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Remove was rejected.'))
    })
  })
})
