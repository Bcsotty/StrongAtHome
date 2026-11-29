import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Workout } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { WorkoutDetailsSheet } from './WorkoutDetailsSheet'

const timestamp = '2026-10-26T12:00:00.000Z'
const workout: Workout = { id: 'w1', name: 'Push day', notes: 'Felt strong', startedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }

let databaseName = ''
let repository: WorkoutRepository

beforeEach(async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) // useScrollLock restores scroll on unmount; jsdom doesn't implement it
  databaseName = `workout-details-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  await repository.saveWorkout(workout)
})

afterEach(async () => {
  cleanup()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
  vi.restoreAllMocks()
})

const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })

function setup() {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(<WorkoutDetailsSheet repository={repository} workout={workout} defaultRestSeconds={90} onSaved={onSaved} onClose={onClose} />)
  return { onSaved, onClose }
}

it('opens as a dialog prefilled with the stored values and 16px-safe limits', () => {
  setup()

  expect(screen.getByRole('dialog', { name: 'Workout details' })).toBeInTheDocument()
  const name = screen.getByLabelText(/Workout name/)
  expect(name).toHaveValue('Push day')
  expect(name).toHaveAttribute('maxlength', '80')
  const notes = screen.getByLabelText(/Workout notes/)
  expect(notes).toHaveValue('Felt strong')
  expect(notes).toHaveAttribute('maxlength', '1000')
  const rest = screen.getByRole('spinbutton', { name: 'Default rest seconds' })
  expect(rest).toHaveValue(90)
  expect(rest).toHaveAttribute('min', '0')
  expect(rest).toHaveAttribute('max', '3600')
})

it('saves the trimmed details and the new rest default, then closes', async () => {
  const { onSaved, onClose } = setup()

  change(screen.getByLabelText(/Workout name/), '  Leg day  ')
  change(screen.getByLabelText(/Workout notes/), '')
  change(screen.getByRole('spinbutton', { name: 'Default rest seconds' }), '120')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1', name: 'Leg day', notes: undefined }), 120)
  expect(await repository.getWorkout('w1')).toMatchObject({ name: 'Leg day' })
  expect((await repository.getPreferences()).defaultRestSeconds).toBe(120)
})

it('reverts an out-of-range rest value on blur with an inline message and saves nothing', async () => {
  const { onSaved } = setup()
  const rest = screen.getByRole('spinbutton', { name: 'Default rest seconds' })

  change(rest, '99999')
  fireEvent.blur(rest)

  expect(rest).toHaveValue(90)
  expect(screen.getByRole('alert')).toHaveTextContent('Default rest must be a whole number of seconds from 0 to 3600.')
  expect(onSaved).not.toHaveBeenCalled()
  expect((await repository.getPreferences()).defaultRestSeconds).not.toBe(99999)
})

it('refuses to save a blank or fractional rest value, reverting it', async () => {
  const { onSaved, onClose } = setup()
  const rest = screen.getByRole('spinbutton', { name: 'Default rest seconds' })

  change(rest, '1.5')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(rest).toHaveValue(90)
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(onSaved).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

it('shows a repository failure inline and stays open', async () => {
  vi.spyOn(repository, 'updateWorkoutDetails').mockRejectedValue(new Error('Could not save workout details.'))
  const { onSaved, onClose } = setup()

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save workout details.')
  expect(onSaved).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

it('closes without saving from the Close button', async () => {
  const { onSaved, onClose } = setup()

  fireEvent.click(screen.getByRole('button', { name: 'Close' }))

  expect(onClose).toHaveBeenCalledOnce()
  expect(onSaved).not.toHaveBeenCalled()
})
