import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExercisePicker } from './ExercisePicker'
import type { Equipment, Exercise } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

let databaseName = ''
let repository: WorkoutRepository
const scrollIntoView = vi.fn()

beforeEach(() => {
  scrollIntoView.mockClear()
  Element.prototype.scrollIntoView = scrollIntoView
})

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

const stamp = '2024-01-01T00:00:00.000Z'
function make(id: string, name: string, category?: string, equipment?: Equipment, archived = false): Exercise {
  return { id, name, category, equipment, measurementMode: 'reps', archived, createdAt: stamp, updatedAt: stamp }
}

const seed: Exercise[] = [
  make('arnold', 'Arnold press', 'Shoulders', 'Dumbell'),
  make('row', 'Barbell row', 'Upper Back', 'Barbell'),
  make('bench', 'Bench press', 'Chest', 'Barbell'),
  make('curl', 'Bicep curl', 'Biceps', 'Dumbell'),
  make('cable', 'Cable fly', 'Chest'),
  make('dbfly', 'Dumbbell fly', 'Chest', 'Dumbell'),
  make('epaule', 'Épaule circles', 'Shoulders', 'Bodyweight'),
  make('mystery', 'Mystery move', 'Rotator cuff', 'Dumbell'),
  make('plank', 'Plank', 'Abs', 'Bodyweight'),
  make('zottman', 'Zottman curl', 'Biceps', 'Dumbell'),
  make('old', 'Archived lift', 'Chest', 'Barbell', true),
]

async function setup(props: Partial<Parameters<typeof ExercisePicker>[0]> = {}, items: Exercise[] = seed) {
  databaseName = `picker-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  await Promise.all(items.map((item) => repository.saveExercise(item)))
  const onAdd = vi.fn()
  const onClose = vi.fn()
  render(<ExercisePicker repository={repository} onAdd={onAdd} onClose={onClose} {...props} />)
  await screen.findAllByRole('checkbox')
  return { onAdd, onClose }
}

const names = () => screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-labelledby'))
  .map((id) => document.getElementById(id ?? '')?.textContent)
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
const search = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search exercises' }), { target: { value } })
const pick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))

describe('ExercisePicker', () => {
  it('is a labelled modal dialog listing non-archived exercises with body part and equipment', async () => {
    await setup()
    const dialog = screen.getByRole('dialog', { name: 'Add exercises' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.queryByRole('checkbox', { name: 'Archived lift' })).toBeNull()
    expect(screen.getAllByRole('checkbox')).toHaveLength(seed.length - 1)
    expect(screen.getByRole('checkbox', { name: 'Bench press' })).toHaveAccessibleDescription('Chest · Barbell')
    expect(screen.getByRole('checkbox', { name: 'Plank' })).toHaveAccessibleDescription('Abs · Bodyweight')
    expect(screen.getByRole('checkbox', { name: 'Cable fly' })).toHaveAccessibleDescription('Chest')
  })

  it('accepts a custom title and has Close, New and a disabled Add in the header', async () => {
    await setup({ title: 'Pick movements' })
    expect(screen.getByRole('dialog', { name: 'Pick movements' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'New' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  it('groups results under letter headings in alphabetical order', async () => {
    await setup()
    expect(headings()).toEqual(['A', 'B', 'C', 'D', 'E', 'M', 'P', 'Z'])
    const bSection = screen.getByRole('heading', { level: 3, name: 'B' }).closest('section') as HTMLElement
    expect(within(bSection).getAllByRole('checkbox')).toHaveLength(3)
    expect(names()).toEqual(['Arnold press', 'Barbell row', 'Bench press', 'Bicep curl', 'Cable fly', 'Dumbbell fly', 'Épaule circles', 'Mystery move', 'Plank', 'Zottman curl'])
  })

  it('narrows results by name, body part, equipment and ignores case and diacritics', async () => {
    await setup()
    search('PRESS')
    expect(names()).toEqual(['Arnold press', 'Bench press'])
    search('biceps')
    expect(names()).toEqual(['Bicep curl', 'Zottman curl'])
    search('bodyweight')
    expect(names()).toEqual(['Épaule circles', 'Plank'])
    search('epaule')
    expect(names()).toEqual(['Épaule circles'])
    search('ÉPAULE')
    expect(names()).toEqual(['Épaule circles'])
    search('  ')
    expect(names()).toHaveLength(seed.length - 1)
  })

  it('combines the body part and equipment filters with search', async () => {
    await setup()
    const bodyPart = screen.getByRole('combobox', { name: 'Body part' })
    const equipment = screen.getByRole('combobox', { name: 'Equipment' })
    expect(bodyPart).toHaveValue('')
    expect(within(bodyPart).getByRole('option', { name: 'Any body part' })).toBeTruthy()
    expect(within(equipment).getByRole('option', { name: 'Any equipment' })).toBeTruthy()
    expect(within(bodyPart).getByRole('option', { name: 'Rotator cuff' })).toBeTruthy()

    fireEvent.change(bodyPart, { target: { value: 'Chest' } })
    expect(names()).toEqual(['Bench press', 'Cable fly', 'Dumbbell fly'])
    fireEvent.change(equipment, { target: { value: 'Barbell' } })
    expect(names()).toEqual(['Bench press'])
    fireEvent.change(bodyPart, { target: { value: '' } })
    expect(names()).toEqual(['Barbell row', 'Bench press'])
    search('row')
    expect(names()).toEqual(['Barbell row'])
  })

  it('reverses the order with the sort toggle', async () => {
    await setup()
    const toggle = screen.getByRole('button', { name: 'Sort Z to A' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)

    const reversed = screen.getByRole('button', { name: 'Sort A to Z' })
    expect(reversed).toHaveAttribute('aria-pressed', 'true')
    expect(headings()).toEqual(['Z', 'P', 'M', 'E', 'D', 'C', 'B', 'A'])
    expect(names()[0]).toBe('Zottman curl')
    expect(names().slice(-3)).toEqual(['Bench press', 'Barbell row', 'Arnold press'])
  })

  it('offers jump links only for letters present, targeting and focusing their sections', async () => {
    await setup()
    const nav = screen.getByRole('navigation', { name: 'Jump to letter' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['A', 'B', 'C', 'D', 'E', 'M', 'P', 'Z'])

    const heading = screen.getByRole('heading', { level: 3, name: 'M' })
    const link = within(nav).getByRole('link', { name: 'M' })
    expect(link).toHaveAttribute('href', `#${heading.id}`)
    fireEvent.click(link)
    expect(heading).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalled()
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(heading)

    search('chest')
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['B', 'C', 'D'])
  })

  it('selects several exercises, shows the count, and passes them to onAdd in selection order before closing', async () => {
    const { onAdd, onClose } = await setup()
    pick('Zottman curl')
    pick('Arnold press')
    pick('Bench press')
    expect(screen.getByRole('button', { name: 'Add (3)' })).toBeEnabled()

    pick('Arnold press')
    expect(screen.getByRole('button', { name: 'Add (2)' })).toBeEnabled()
    pick('Arnold press')
    fireEvent.click(screen.getByRole('button', { name: 'Add (3)' }))

    expect(onAdd).toHaveBeenCalledTimes(1)
    expect((onAdd.mock.calls[0][0] as Exercise[]).map((exercise) => exercise.id)).toEqual(['zottman', 'bench', 'arnold'])
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onAdd.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0])
  })

  it('keeps the selection while filtering', async () => {
    await setup()
    pick('Bench press')
    search('zottman')
    expect(screen.queryByRole('checkbox', { name: 'Bench press' })).toBeNull()
    pick('Zottman curl')
    expect(screen.getByRole('button', { name: 'Add (2)' })).toBeTruthy()
    search('')
    expect(screen.getByRole('checkbox', { name: 'Bench press' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Zottman curl' })).toBeChecked()
  })

  it('shows disabled exercises as Added and does not let them be selected', async () => {
    const { onAdd } = await setup({ disabledExerciseIds: ['bench'] })
    const box = screen.getByRole('checkbox', { name: 'Bench press' })
    expect(box).toBeDisabled()
    expect(box).toHaveAccessibleDescription(/Added/)
    expect(within(box.closest('li') as HTMLElement).getByText('Added')).toBeTruthy()
    fireEvent.click(box)
    expect(box).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('shows an empty state whose Create button opens the form with the typed name', async () => {
    await setup()
    search('Sissy squat')
    expect(screen.getByText('No exercises match')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryByRole('navigation', { name: 'Jump to letter' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Create “Sissy squat”' }))
    expect(screen.getByRole('dialog', { name: 'New exercise' })).toBeTruthy()
    expect(screen.getByLabelText(/exercise name/i)).toHaveValue('Sissy squat')
  })

  it('offers no Create button in the empty state when nothing was typed', async () => {
    await setup({}, [make('only', 'Only one', 'Abs')])
    fireEvent.change(screen.getByRole('combobox', { name: 'Equipment' }), { target: { value: 'Barbell' } })
    expect(screen.getByText('No exercises match')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Create/ })).toBeNull()
  })

  it('creates a new exercise from New, refreshes the list and selects it', async () => {
    const { onAdd } = await setup()
    search('nothing matches this')
    fireEvent.click(screen.getByRole('button', { name: 'Create “nothing matches this”' }))
    fireEvent.change(screen.getByLabelText(/exercise name/i), { target: { value: 'Sissy squat' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Body part' }), { target: { value: 'Quads' } })
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    const created = await screen.findByRole('checkbox', { name: 'Sissy squat' })
    expect(created).toBeChecked()
    expect(screen.getByRole('searchbox', { name: 'Search exercises' })).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add (1)' })).toBeEnabled()
    expect((await repository.listExercises()).map((exercise) => exercise.name)).toContain('Sissy squat')

    fireEvent.click(screen.getByRole('button', { name: 'Add (1)' }))
    const added = onAdd.mock.calls[0][0] as Exercise[]
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ name: 'Sissy squat', category: 'Quads' })
  })

  it('validates the new exercise and keeps the picker list untouched until saved', async () => {
    await setup()
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/exercise name is required/i)
    expect(await repository.listExercises()).toHaveLength(seed.length - 1)
  })

  it('returns to the list when New is cancelled, and Escape then only closes the form', async () => {
    const { onClose } = await setup()
    pick('Plank')
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.queryByRole('checkbox', { name: 'Plank' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('checkbox', { name: 'Plank' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'New' })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Add exercises' })).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes with the Close button', async () => {
    const { onClose, onAdd } = await setup()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    databaseName = `picker-test-${crypto.randomUUID()}`
    repository = new WorkoutRepository(databaseName)
    await repository.saveExercise(seed[0])
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Add exercises trigger</button>
          {open && <ExercisePicker repository={repository} onAdd={vi.fn()} onClose={() => setOpen(false)} />}
        </>
      )
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'Add exercises trigger' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Add exercises' })
    await screen.findByRole('checkbox', { name: 'Arnold press' })
    expect(dialog.contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('traps Tab inside the dialog', async () => {
    await setup()
    const dialog = screen.getByRole('dialog')
    const close = screen.getByRole('button', { name: 'Close' })
    close.focus()
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(close)
  })

  it('reports a load failure', async () => {
    databaseName = `picker-test-${crypto.randomUUID()}`
    repository = new WorkoutRepository(databaseName)
    vi.spyOn(repository, 'listExercises').mockRejectedValue(new Error('nope'))
    render(<ExercisePicker repository={repository} onAdd={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i)
    await waitFor(() => expect(screen.queryByText(/loading/i)).toBeNull())
  })

  it('locks background scrolling while open and releases it on close', async () => {
    await setup()
    expect(document.body.style.position).toBe('fixed')

    cleanup()
    expect(document.body.style.position).toBe('')
  })

  describe('search keeps the keyboard open', () => {
    const searchbox = () => screen.getByRole('searchbox', { name: 'Search exercises' })
    const row = (name: string) => screen.getByRole('checkbox', { name }).closest('label') as HTMLElement

    it('does not offer Clear search while the query is empty', async () => {
      await setup()
      expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    })

    it('Clear search empties the query, restores the full list and keeps focus in the search field', async () => {
      await setup()
      searchbox().focus()
      search('curl')
      expect(names()).toEqual(['Bicep curl', 'Zottman curl'])

      const clear = screen.getByRole('button', { name: 'Clear search' })
      fireEvent.mouseDown(clear)
      fireEvent.click(clear)

      expect(searchbox()).toHaveValue('')
      expect(names()).toHaveLength(10)
      expect(searchbox()).toHaveFocus()
      expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    })

    it('Clear search press does not take focus away from the search field', async () => {
      await setup()
      searchbox().focus()
      search('curl')

      expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Clear search' }))).toBe(false)
    })

    it('presses on a result row do not blur the search field while it is focused', async () => {
      await setup()
      searchbox().focus()
      search('curl')

      expect(fireEvent.mouseDown(row('Bicep curl'))).toBe(false)
    })

    it('presses on a result row behave normally when the search field is not focused', async () => {
      await setup()
      search('curl')
      screen.getByRole('button', { name: 'Close' }).focus()

      expect(fireEvent.mouseDown(row('Bicep curl'))).toBe(true)
    })

    it('does not suppress presses on rows that are already added', async () => {
      await setup({ disabledExerciseIds: ['bench'] })
      searchbox().focus()

      expect(fireEvent.mouseDown(row('Bench press'))).toBe(true)
    })

    it('selecting and unselecting a result keeps the query and the focus in the search field', async () => {
      await setup()
      searchbox().focus()
      search('curl')

      fireEvent.mouseDown(row('Bicep curl'))
      // Some browsers move focus to the checkbox when a label is activated; it must come back.
      screen.getByRole('checkbox', { name: 'Bicep curl' }).focus()
      pick('Bicep curl')
      expect(screen.getByRole('button', { name: 'Add (1)' })).toBeVisible()
      expect(searchbox()).toHaveValue('curl')
      expect(searchbox()).toHaveFocus()

      fireEvent.mouseDown(row('Bicep curl'))
      pick('Bicep curl')
      expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
      expect(searchbox()).toHaveValue('curl')
      expect(searchbox()).toHaveFocus()
    })

    it('keyboard activation of a focused checkbox still toggles it and keeps focus there', async () => {
      await setup()
      const box = screen.getByRole('checkbox', { name: 'Bicep curl' })
      box.focus()

      fireEvent.keyDown(box, { key: ' ' })
      fireEvent.click(box)

      expect(box).toBeChecked()
      expect(box).toHaveFocus()
    })

    it('a stale press on a row does not steal focus from a later keyboard toggle', async () => {
      await setup()
      searchbox().focus()
      fireEvent.mouseDown(row('Bicep curl'))
      const other = screen.getByRole('checkbox', { name: 'Plank' })
      other.focus()

      fireEvent.keyDown(other, { key: ' ' })
      fireEvent.click(other)

      expect(other).toBeChecked()
      expect(other).toHaveFocus()
    })
  })
})
