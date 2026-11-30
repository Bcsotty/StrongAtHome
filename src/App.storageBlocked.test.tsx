import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App'
import { closeWorkoutDatabase, DATABASE_NAME, DatabaseBlockedError } from './storage/database'
import { dismissStorageBlocked, reportStorageError } from './storageErrors'

afterEach(async () => {
  cleanup()
  dismissStorageBlocked()
  vi.unstubAllGlobals()
  await closeWorkoutDatabase()
  indexedDB.deleteDatabase(DATABASE_NAME)
})

it('shows a dismissible app-level alert with a Reload button when storage is blocked', async () => {
  const reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  render(<App />)
  expect(screen.queryByText(/open in another tab/i)).not.toBeInTheDocument()

  act(() => reportStorageError(new DatabaseBlockedError()))
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent('Strong at Home is open in another tab. Close other tabs or reload to finish updating.')

  fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
  expect(reload).toHaveBeenCalledTimes(1)

  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/open in another tab/i)).not.toBeInTheDocument()
})
