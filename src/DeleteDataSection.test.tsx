import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeleteDataSection } from './DeleteDataSection'
import type { WorkoutRepository } from './storage/repository'

afterEach(cleanup)

function setup(deleteAllData: () => Promise<void> = async () => undefined) {
  const repository = { deleteAllData: vi.fn(deleteAllData) } as unknown as WorkoutRepository
  const reload = vi.fn()
  render(<DeleteDataSection repository={repository} reload={reload} />)
  return { deleteAllData: vi.mocked(repository.deleteAllData), reload, button: screen.getByRole('button', { name: 'Delete all data' }) }
}

describe('DeleteDataSection', () => {
  it('explains the action and offers a full-width "Delete all data" button', () => {
    const { button } = setup()
    expect(screen.getByText('Removes every workout, template, folder, custom exercise and setting from this device. Download a backup first if you want to keep anything.')).toBeVisible()
    expect(button).toHaveClass('settings-delete-button')
  })

  it('asks for a destructive confirmation and deletes nothing yet', () => {
    const { button, deleteAllData } = setup()
    fireEvent.click(button)
    const dialog = screen.getByRole('dialog', { name: 'Delete all data?' })
    expect(within(dialog).getByText('This permanently deletes all workouts, templates, folders, exercises and settings stored on this device. This cannot be undone.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Delete everything' })).toHaveClass('confirm-danger')
    expect(deleteAllData).not.toHaveBeenCalled()
  })

  it('cancelling changes nothing and returns focus to the button', async () => {
    const { button, deleteAllData, reload } = setup()
    button.focus()
    fireEvent.click(button)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(deleteAllData).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(button).toHaveFocus()
  })

  it('deletes and then reloads when confirmed', async () => {
    const { button, deleteAllData, reload } = setup()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(deleteAllData).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error, keeps the page and allows a retry when deletion fails', async () => {
    let fail = true
    const { button, deleteAllData, reload } = setup(async () => { if (fail) throw new Error('Disk is full') })
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk is full')
    expect(reload).not.toHaveBeenCalled()
    expect(button).toBeEnabled()

    fail = false
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(deleteAllData).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('falls back to a generic message for non-Error failures', async () => {
    const { button } = setup(() => Promise.reject('nope'))
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete your data. Nothing was changed.')
  })

  it('disables the button while deleting so it cannot run twice', async () => {
    let finish!: () => void
    const { button, deleteAllData } = setup(() => new Promise<void>((resolve) => { finish = resolve }))
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }))
    await waitFor(() => expect(button).toBeDisabled())
    fireEvent.click(button)
    expect(deleteAllData).toHaveBeenCalledTimes(1)
    finish()
  })
})
