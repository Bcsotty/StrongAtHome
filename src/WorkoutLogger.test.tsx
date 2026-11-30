import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  BENCH, PLANK, PUSH_UP, addViaPicker, checkbox, confirmDialog, exerciseName, finishedHistory, kit, mountLogger, openMenu,
  openWorkout, rowControl, statusText, useIsolatedRepository,
} from './workoutLoggerTestKit'

useIsolatedRepository()

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
const elapsedLine = () => document.querySelector('.workout-elapsed-line')!.textContent ?? ''
const activeEntries = async () => kit.repository.listWorkoutExercises((await kit.repository.getActiveWorkout())!.id)

describe('WorkoutLogger loading', () => {
  it('leaves for Home when there is no active workout', async () => {
    const onExit = vi.fn()
    mountLogger(onExit)
    expect(screen.getByText('Loading workout…')).toBeInTheDocument()
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1))
  })

  it('shows the active workout with a toolbar, a Home link and an empty state', async () => {
    const onExit = vi.fn()
    await openWorkout({ name: 'Monday strength', onExit })
    expect(screen.getByRole('heading', { level: 1, name: 'Monday strength' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish workout' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add exercises' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'No exercises yet' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '← Home' }))
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('renders the exercises already in the workout, with their stored sets', async () => {
    const workout = await kit.repository.startOrResumeWorkout('Resume me')
    const entry = await kit.repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: BENCH, order: 0, seedPlannedSets: true })
    await kit.repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 5, loadAdjustmentKg: 30 })
    mountLogger()
    expect(await screen.findByRole('heading', { level: 2, name: 'Barbell bench press' })).toBeInTheDocument()
    expect(await screen.findByLabelText(rowControl('Reps', 2, 'Barbell bench press'))).toHaveValue('5')
    expect(screen.getByLabelText(rowControl('Load (kg)', 2, 'Barbell bench press'))).toHaveValue('30')
    expect(screen.queryByText('No exercises yet')).toBeNull()
  })
})

describe('WorkoutLogger adding exercises', () => {
  it('adds planned rows prefilled from the last session, with Previous values', async () => {
    await finishedHistory([{ reps: 8, kg: 40 }, { reps: 6, kg: 42.5 }])
    await openWorkout()
    await addViaPicker(BENCH)

    expect(screen.getByLabelText(rowControl('Reps', 1, 'Barbell bench press'))).toHaveValue('8')
    expect(screen.getByLabelText(rowControl('Load (kg)', 1, 'Barbell bench press'))).toHaveValue('40')
    expect(screen.getByLabelText(rowControl('Reps', 2, 'Barbell bench press'))).toHaveValue('6')
    expect(screen.getByText('+40 kg × 8')).toBeInTheDocument()
    expect(screen.getByText('+42.5 kg × 6')).toBeInTheDocument()
    expect(checkbox(1, 'Barbell bench press')).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(statusText()).toContain('Exercise added.'))
    expect(await kit.repository.listSets((await activeEntries())[0].id)).toHaveLength(2)
  })

  it('starts with one empty row when there is no history, and lists added exercises as taken', async () => {
    await openWorkout()
    await addViaPicker(PLANK, PUSH_UP)
    await waitFor(() => expect(statusText()).toContain('2 exercises added.'))
    expect(screen.getByLabelText(rowControl('Time', 1, 'Plank'))).toHaveValue('')

    fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
    const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
    expect(await within(picker).findByRole('checkbox', { name: 'Plank' })).toBeDisabled()
  })

  it('keeps the exercises that were added when a later one fails, and says so', async () => {
    await openWorkout()
    const original = kit.repository.addExerciseToWorkout.bind(kit.repository)
    let calls = 0
    vi.spyOn(kit.repository, 'addExerciseToWorkout').mockImplementation((input) => ++calls === 1 ? original(input) : Promise.reject(new Error('disk full')))
    const [first, second] = await Promise.all([exerciseName(PLANK), exerciseName(PUSH_UP)])

    fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
    const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
    fireEvent.click(await within(picker).findByRole('checkbox', { name: first }))
    fireEvent.click(await within(picker).findByRole('checkbox', { name: second }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add (2)' }))

    await waitFor(() => expect(statusText()).toContain(`Added 1 of 2 exercises. ${second} could not be added. Please try again.`))
    expect(headings()).toEqual([first])
  })

  it('reports a failed single add', async () => {
    await openWorkout()
    vi.spyOn(kit.repository, 'addExerciseToWorkout').mockRejectedValue(new Error('nope'))
    fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
    const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
    fireEvent.click(await within(picker).findByRole('checkbox', { name: 'Plank' }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add (1)' }))
    await waitFor(() => expect(statusText()).toContain('Could not add that exercise. Please try again.'))
  })
})

describe('WorkoutLogger sets', () => {
  it('completes a row with the check button and saves the values', async () => {
    await finishedHistory([{ reps: 8, kg: 40 }])
    await openWorkout()
    await addViaPicker(BENCH)

    fireEvent.change(screen.getByLabelText(rowControl('Reps', 1, 'Barbell bench press')), { target: { value: '9' } })
    fireEvent.click(checkbox(1, 'Barbell bench press'))

    await waitFor(() => {
      expect(checkbox(1, 'Barbell bench press')).toHaveAttribute('aria-pressed', 'true')
      expect(statusText()).toContain('Logged best: Most reps.')
    })
    const [saved] = await kit.repository.listSets((await activeEntries())[0].id)
    expect(saved).toMatchObject({ reps: 9, loadAdjustmentKg: 40 })
    expect(saved.completedAt).toBeDefined()
  })

  it('does not complete a row that is missing its reps', async () => {
    await openWorkout()
    await addViaPicker(BENCH)
    fireEvent.click(checkbox(1, 'Barbell bench press'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(checkbox(1, 'Barbell bench press')).toHaveAttribute('aria-pressed', 'false')
  })

  it('adds a set with the add-set button', async () => {
    await openWorkout()
    await addViaPicker(BENCH)
    fireEvent.click(screen.getByRole('button', { name: 'Add set to Barbell bench press' }))
    expect(await screen.findByLabelText(rowControl('Reps', 2, 'Barbell bench press'))).toBeInTheDocument()
  })
})

describe('WorkoutLogger status announcements', () => {
  it('announces a repeated status again instead of ignoring the identical text', async () => {
    await finishedHistory([{ reps: 8, kg: 40 }, { reps: 7, kg: 40 }, { reps: 6, kg: 40 }, { reps: 5, kg: 40 }])
    await openWorkout()
    await addViaPicker(BENCH)
    await waitFor(() => expect(statusText()).toContain('Exercise added.'))

    // A live region only announces DOM changes, so identical text that causes no mutation is never re-announced.
    // Record every mutation that leaves the region showing this message.
    const region = screen.getAllByRole('status').find((node) => node.textContent?.includes('Exercise added.'))!
    const announced: string[] = []
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const written = record.type === 'characterData' ? [record.target] : [...record.addedNodes]
        if (written.some((node) => node.textContent === 'Set 2 deleted')) announced.push('Set 2 deleted')
      }
    })
    observer.observe(region, { childList: true, characterData: true, subtree: true })
    try {
      openMenu('Set 2 options for Barbell bench press', 'Delete set')
      await waitFor(() => expect(screen.queryByLabelText(rowControl('Reps', 4, 'Barbell bench press'))).toBeNull())
      await waitFor(() => expect(announced).toHaveLength(1))

      openMenu('Set 2 options for Barbell bench press', 'Delete set')
      await waitFor(() => expect(screen.queryByLabelText(rowControl('Reps', 3, 'Barbell bench press'))).toBeNull())
      await waitFor(() => expect(announced).toHaveLength(2))
    } finally {
      observer.disconnect()
    }
    expect(statusText()).toContain('Set 2 deleted')
  })

  it('shows a status in the same commit as the change that caused it', async () => {
    await finishedHistory([{ reps: 8, kg: 40 }])
    await openWorkout()
    await addViaPicker(BENCH)
    fireEvent.change(screen.getByLabelText(rowControl('Reps', 1, 'Barbell bench press')), { target: { value: '9' } })
    fireEvent.click(checkbox(1, 'Barbell bench press'))

    await waitFor(() => expect(checkbox(1, 'Barbell bench press')).toHaveAttribute('aria-pressed', 'true'))
    expect(statusText()).toContain('Logged best: Most reps.')
  })
})

describe('WorkoutLogger exercise list', () => {
  it('removes an exercise after confirming', async () => {
    await openWorkout()
    const [plank, pushUp] = await addViaPicker(PLANK, PUSH_UP)
    openMenu(`Actions for ${plank}`, 'Remove exercise')
    await confirmDialog(`Remove ${plank}?`, 'Remove exercise')

    await waitFor(() => expect(headings()).toEqual([pushUp]))
    const stored = await activeEntries()
    expect(stored.map((entry) => entry.exerciseNameSnapshot)).toEqual([pushUp])
    expect(stored[0].order).toBe(0)
  })

  it('keeps the exercise when the removal is declined', async () => {
    await openWorkout()
    const [plank] = await addViaPicker(PLANK)
    openMenu(`Actions for ${plank}`, 'Remove exercise')
    await confirmDialog(`Remove ${plank}?`, 'Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(headings()).toEqual([plank])
  })

  it('moves an exercise up and down and keeps the order', async () => {
    await openWorkout()
    const [plank, pushUp] = await addViaPicker(PLANK, PUSH_UP)
    expect(screen.getByRole('button', { name: `Move ${plank} up` })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: `Move ${pushUp} up` }))
    await waitFor(() => expect(headings()).toEqual([pushUp, plank]))
    expect((await activeEntries()).map((entry) => entry.exerciseNameSnapshot)).toEqual([pushUp, plank])

    fireEvent.click(screen.getByRole('button', { name: `Move ${pushUp} down` }))
    await waitFor(() => expect(headings()).toEqual([plank, pushUp]))
  })
})

describe('WorkoutLogger menu and details', () => {
  it('saves a new name and rest default from the details sheet', async () => {
    await openWorkout({ name: 'Old name' })
    openMenu('Workout options', 'Edit name & notes')
    const sheet = await screen.findByRole('dialog', { name: 'Workout details' })
    fireEvent.change(within(sheet).getByLabelText(/^Workout name/), { target: { value: 'Leg day' } })
    fireEvent.change(within(sheet).getByRole('spinbutton', { name: 'Default rest seconds' }), { target: { value: '75' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Leg day' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Workout details' })).toBeNull())
    expect(statusText()).toContain('Workout details saved.')
    expect((await kit.repository.getActiveWorkout())!.name).toBe('Leg day')
    expect((await kit.repository.getPreferences()).defaultRestSeconds).toBe(75)
  })

  it('saves the workout as a template from the in-app prompt', async () => {
    await openWorkout({ name: 'Push day' })
    await addViaPicker(PUSH_UP)
    openMenu('Workout options', 'Save as template')
    const dialog = await screen.findByRole('dialog', { name: 'Save as template' })
    expect(within(dialog).getByLabelText('Template name')).toHaveValue('Push day')
    fireEvent.change(within(dialog).getByLabelText('Template name'), { target: { value: 'My push' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(statusText()).toContain('Template “My push” saved.'))
    expect((await kit.repository.listTemplates()).map((template) => template.name)).toContain('My push')
  })

  it('asks for an exercise before saving an empty workout as a template', async () => {
    await openWorkout()
    openMenu('Workout options', 'Save as template')
    expect(await screen.findByText('Add an exercise before saving this workout as a template.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    ['the bottom button', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel workout' }))],
    ['the menu', () => openMenu('Workout options', 'Cancel workout')],
  ])('cancels and deletes the workout from %s after confirming', async (_label, trigger) => {
    const onExit = vi.fn()
    await openWorkout({ onExit })
    await addViaPicker(PLANK)
    trigger()
    await confirmDialog('Cancel this workout?', 'Cancel workout')
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1))
    expect(await kit.repository.listWorkouts()).toHaveLength(0)
  })

  it('keeps the workout when cancelling is declined', async () => {
    const onExit = vi.fn()
    await openWorkout({ onExit })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel workout' }))
    await confirmDialog('Cancel this workout?', 'Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(onExit).not.toHaveBeenCalled()
    expect(await kit.repository.listWorkouts()).toHaveLength(1)
  })
})

describe('WorkoutLogger elapsed time', () => {
  it('shows the time since the workout started and keeps counting', async () => {
    await openWorkout({ startedAt: new Date(Date.now() - 125_000) })
    expect(elapsedLine()).toMatch(/Elapsed time 2:0[5-9]/)
    const before = elapsedLine()
    await waitFor(() => expect(elapsedLine()).not.toBe(before), { timeout: 2500 })
  })

  it('shows hours once the workout has run past one hour', async () => {
    await openWorkout({ startedAt: new Date(Date.now() - 3_725_000) })
    expect(elapsedLine()).toMatch(/1:02:\d\d/)
  })
})
