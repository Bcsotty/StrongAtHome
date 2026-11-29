import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  BENCH, PLANK, addViaPicker, checkbox, confirmDialog, finishedHistory, kit, openWorkout, rowControl, statusText, useIsolatedRepository,
} from './workoutLoggerTestKit'

useIsolatedRepository()

const FINISHED = 'Workout finished and saved on this device.'
const bench = 'Barbell bench press'
const finishButton = () => screen.getByRole('button', { name: 'Finish workout' })

/** Two planned bench rows (from history) with the first one checked off. */
async function benchWithOneDone(options: { startedAt?: Date; onExit?: () => void } = {}) {
  await finishedHistory([{ reps: 8, kg: 40 }, { reps: 6, kg: 40 }])
  const workout = await openWorkout(options)
  await addViaPicker(BENCH)
  fireEvent.click(checkbox(1, bench))
  await waitFor(() => expect(checkbox(1, bench)).toHaveAttribute('aria-pressed', 'true'))
  return workout
}

describe('WorkoutLogger finish', () => {
  it('discards unchecked sets after confirming and shows the finished, read-only view', async () => {
    const workout = await benchWithOneDone({ startedAt: new Date(Date.now() - 3_600_000) })
    fireEvent.click(finishButton())
    await confirmDialog('Finish with 1 incomplete set?', 'Discard and finish')

    await waitFor(() => expect(statusText()).toContain(FINISHED))
    expect(statusText()).toContain('1 incomplete set was discarded.')
    expect((await kit.repository.getWorkout(workout.id))!.completedAt).toBeDefined()
    const [entry] = await kit.repository.listWorkoutExercises(workout.id)
    expect(await kit.repository.listSets(entry.id)).toHaveLength(1)

    // Read-only: no finish button, picker, cancel, row inputs or check buttons; the elapsed line is labelled "Completed".
    expect(screen.queryByRole('button', { name: 'Finish workout' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add exercises' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel workout' })).toBeNull()
    expect(screen.queryByLabelText(rowControl('Reps', 1, bench))).toBeNull()
    expect(screen.queryByRole('button', { name: rowControl('Complete', 1, bench) })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add set to Barbell bench press' })).toBeNull()
    const row = screen.getByRole('group', { name: `Set 1 of ${bench}` })
    expect(row).toHaveTextContent('Completed')
    expect(document.querySelector('.workout-elapsed-line')).toHaveTextContent(/Completed · 1:00:0\d/)

    // The only menu item left is Save as template.
    fireEvent.click(screen.getByRole('button', { name: 'Workout options' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Save as template'])
  })

  it('finishes with a plain confirmation when every set is checked', async () => {
    const workout = await benchWithOneDone()
    fireEvent.click(checkbox(2, bench))
    await waitFor(() => expect(checkbox(2, bench)).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(finishButton())
    await confirmDialog('Finish this workout?', 'Finish workout')

    await waitFor(() => expect(statusText()).toContain(FINISHED))
    expect(statusText()).not.toContain('discarded')
    const [entry] = await kit.repository.listWorkoutExercises(workout.id)
    expect(await kit.repository.listSets(entry.id)).toHaveLength(2)
  })

  it('removes exercises that have no completed sets and mentions it', async () => {
    const workout = await benchWithOneDone()
    await addViaPicker(PLANK)
    fireEvent.click(finishButton())
    await confirmDialog('Finish with 2 incomplete sets?', 'Discard and finish')

    await waitFor(() => expect(statusText()).toContain('2 incomplete sets were discarded and 1 exercise without completed sets was removed.'))
    expect(screen.queryByRole('heading', { level: 2, name: 'Plank' })).toBeNull()
    expect(await kit.repository.listWorkoutExercises(workout.id)).toHaveLength(1)
  })

  it('stays on the workout when the finish confirmation is declined', async () => {
    await benchWithOneDone()
    fireEvent.click(finishButton())
    await confirmDialog(/^Finish with/, 'Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(statusText()).not.toContain(FINISHED)
    expect(finishButton()).toBeEnabled()
    expect(await kit.repository.getActiveWorkout()).toBeDefined()
  })

  it('offers to discard the whole workout when nothing is checked, and leaves for Home', async () => {
    const onExit = vi.fn()
    await openWorkout({ onExit })
    await addViaPicker(BENCH)
    fireEvent.click(finishButton())
    await confirmDialog('No completed sets', 'Discard workout')

    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1))
    expect(await kit.repository.listWorkouts()).toHaveLength(0)
  })

  it('keeps an empty workout when discarding is declined', async () => {
    const onExit = vi.fn()
    await openWorkout({ onExit })
    fireEvent.click(finishButton())
    await confirmDialog('No completed sets', 'Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(onExit).not.toHaveBeenCalled()
    expect(await kit.repository.listWorkouts()).toHaveLength(1)
  })

  it('blocks finishing while a stopwatch is running and explains why', async () => {
    await openWorkout()
    await addViaPicker(PLANK)
    fireEvent.click(screen.getByRole('button', { name: 'Start stopwatch for Plank' }))
    fireEvent.click(finishButton())

    expect(await screen.findByText('Stop the running stopwatch before finishing this workout.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await kit.repository.getActiveWorkout())!.completedAt).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: 'Stop stopwatch for Plank' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start stopwatch for Plank' })).toBeInTheDocument())
    fireEvent.click(finishButton())
    expect(await screen.findByRole('dialog', { name: 'No completed sets' })).toBeInTheDocument()
  })

  it('reports a repository failure and stays on the workout', async () => {
    await benchWithOneDone()
    vi.spyOn(kit.repository, 'finishWorkout').mockRejectedValue(new Error('Storage is full.'))
    fireEvent.click(finishButton())
    await confirmDialog(/^Finish with/, 'Discard and finish')
    await waitFor(() => expect(statusText()).toContain('Storage is full.'))
    expect(finishButton()).toBeEnabled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
