import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExerciseForm } from './ExerciseForm'
import type { Exercise } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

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

function setup(props: Partial<Parameters<typeof ExerciseForm>[0]> = {}) {
  databaseName = `exercise-form-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  const onSaved = vi.fn()
  const onCancel = vi.fn()
  render(<ExerciseForm repository={repository} onSaved={onSaved} onCancel={onCancel} {...props} />)
  return { onSaved, onCancel }
}

const existing: Exercise = {
  id: 'existing-1',
  name: 'Goblet squat',
  notes: 'Keep chest up',
  category: 'Quads',
  equipment: 'Dumbell',
  measurementMode: 'reps-load',
  archived: true,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
}

describe('ExerciseForm', () => {
  it('saves a new exercise through the repository and reports it to the parent', async () => {
    const { onSaved } = setup()
    fireEvent.change(screen.getByLabelText(/exercise name/i), { target: { value: '  Cable fly ' } })
    fireEvent.click(screen.getByRole('radio', { name: /time \+ load/i }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Body part' }), { target: { value: 'Chest' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Equipment' }), { target: { value: 'Barbell' } })
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const saved = onSaved.mock.calls[0][0] as Exercise
    expect(saved).toMatchObject({ name: 'Cable fly', category: 'Chest', equipment: 'Barbell', measurementMode: 'time-load', archived: false })
    expect(await repository.listExercises(true)).toEqual([saved])
  })

  it('prefills the name when creating', () => {
    setup({ initialName: 'Sissy squat' })
    expect(screen.getByLabelText(/exercise name/i)).toHaveValue('Sissy squat')
  })

  it('shows validation and does not save or notify when the name is blank', async () => {
    const { onSaved } = setup()
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/exercise name is required/i)
    expect(screen.getByLabelText(/exercise name/i)).toHaveAttribute('aria-invalid', 'true')
    expect(onSaved).not.toHaveBeenCalled()
    expect(await repository.listExercises(true)).toHaveLength(0)
  })

  it('reports a storage failure without notifying the parent', async () => {
    const { onSaved } = setup({ initialName: 'Row' })
    vi.spyOn(repository, 'saveExercise').mockRejectedValueOnce(new Error('disk full'))
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not save this exercise/i)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('edits an existing exercise, keeping its identity and archived state', async () => {
    const { onSaved } = setup({ exercise: existing })
    expect(screen.getByLabelText(/exercise name/i)).toHaveValue('Goblet squat')
    expect(screen.getByRole('radio', { name: /reps \+ load/i })).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Body part' })).toHaveValue('Quads')

    fireEvent.change(screen.getByLabelText(/exercise name/i), { target: { value: 'Heel-elevated goblet squat' } })
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onSaved.mock.calls[0][0]).toMatchObject({ id: 'existing-1', createdAt: existing.createdAt, archived: true, name: 'Heel-elevated goblet squat' })
  })

  it('keeps a custom body part as a selectable option when editing', () => {
    setup({ exercise: { ...existing, category: 'Rotator cuff' } })
    expect(screen.getByRole('combobox', { name: 'Body part' })).toHaveValue('Rotator cuff')
  })

  it('calls onCancel, and offers archive/restore only when editing with a handler', () => {
    const onToggleArchived = vi.fn()
    const { onCancel } = setup({ exercise: existing, onToggleArchived })
    fireEvent.click(screen.getByRole('button', { name: /restore exercise/i }))
    expect(onToggleArchived).toHaveBeenCalledWith(existing)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)

    cleanup()
    render(<ExerciseForm repository={repository} onSaved={vi.fn()} onCancel={vi.fn()} onToggleArchived={onToggleArchived} />)
    expect(screen.queryByRole('button', { name: /archive exercise|restore exercise/i })).toBeNull()
  })
})
