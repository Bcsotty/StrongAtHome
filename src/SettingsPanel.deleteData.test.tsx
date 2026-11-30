import 'fake-indexeddb/auto'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsPanel } from './SettingsPanel'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

const names: string[] = []

afterEach(async () => {
  cleanup()
  for (const name of names.splice(0)) {
    await closeWorkoutDatabase(name)
    indexedDB.deleteDatabase(name)
  }
})

it('puts "Delete all data" at the very bottom of the "Your data" card', async () => {
  const name = `settings-delete-${crypto.randomUUID()}`
  names.push(name)
  render(<SettingsPanel repository={new WorkoutRepository(name)} theme="light" onThemeChange={vi.fn()} onDataChanged={vi.fn()} />)
  await waitFor(() => expect(screen.getByLabelText('Load unit')).toBeEnabled())

  const card = screen.getByRole('heading', { name: 'Your data', level: 2 }).closest('section')!
  const button = within(card).getByRole('button', { name: 'Delete all data' })
  const content = [...card.children].filter((child) => !child.matches('h2'))
  expect(content.at(-1)).toContainElement(button)
  expect(screen.getAllByRole('button', { name: 'Delete all data' })).toHaveLength(1)
})
