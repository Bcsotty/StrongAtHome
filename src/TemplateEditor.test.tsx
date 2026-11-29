import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkoutTemplate } from './domain/types'
import { TemplateEditor } from './TemplateEditor'
import { closeWorkoutDatabase, openWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  if (databaseName) {
    await closeWorkoutDatabase(databaseName)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
    databaseName = ''
  }
  vi.restoreAllMocks()
})

async function setup(props: { templateId?: string } = {}, seed?: () => Promise<void>) {
  databaseName = `template-editor-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  await repository.ensureStarterExercises()
  await seed?.()
  const onSaved = vi.fn()
  const onCancel = vi.fn()
  render(
    <main className="app-shell">
      <TemplateEditor repository={repository} onSaved={onSaved} onCancel={onCancel} {...props} />
    </main>,
  )
  await screen.findByRole('heading', { level: 1 })
  return { onSaved, onCancel }
}

async function pickExercises(...names: string[]) {
  fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add exercises' })
  for (const name of names) fireEvent.click(await within(dialog).findByRole('checkbox', { name }))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Add \(\d+\)$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

const exerciseCard = (name: string) => screen.getByRole('group', { name })
const setGroup = (exercise: string, set: number) => within(exerciseCard(exercise)).getByRole('group', { name: `${exercise} — set ${set}` })

async function savedTemplates() {
  return repository.listTemplates()
}

describe('TemplateEditor — creating', () => {
  it('shows a New template editor with name, folder, add exercises, Save and Cancel', async () => {
    await setup()

    expect(screen.getByRole('heading', { level: 1, name: 'New template' })).toBeVisible()
    expect(screen.getByLabelText('Template name')).toHaveAttribute('maxlength', '80')
    expect(screen.getByLabelText('Folder')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add exercises' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save template' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()
  })

  it('shows inline alerts for a missing name and no exercises, and saves nothing', async () => {
    await setup()

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Enter a template name.')
    expect(alert).toHaveTextContent('Add at least one exercise.')
    expect(screen.getByLabelText('Template name')).toHaveAttribute('aria-invalid', 'true')
    expect(await savedTemplates()).toEqual([])
  })

  it('adds exercises through the picker, with a target set per exercise and mode-specific fields', async () => {
    await setup()

    await pickExercises('Barbell bench press', 'Plank')

    const bench = setGroup('Barbell bench press', 1)
    expect(within(bench).getByLabelText('Reps')).toBeVisible()
    expect(within(bench).getByLabelText('Load (kg)')).toBeVisible()
    expect(within(bench).queryByLabelText('Duration (sec)')).toBeNull()
    const plank = setGroup('Plank', 1)
    expect(within(plank).getByLabelText('Duration (sec)')).toBeVisible()
    expect(within(plank).queryByLabelText('Reps')).toBeNull()
    expect(within(exerciseCard('Plank')).getByLabelText('Rest after each set (sec)')).toBeVisible()
  })

  it('does not offer exercises that are already in the template', async () => {
    await setup()
    await pickExercises('Plank')

    fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add exercises' })

    expect(await within(dialog).findByRole('checkbox', { name: 'Plank' })).toBeDisabled()
  })

  it('adds and removes sets, but keeps at least one', async () => {
    await setup()
    await pickExercises('Plank')
    const card = exerciseCard('Plank')

    fireEvent.click(within(card).getByRole('button', { name: 'Add set to Plank' }))
    expect(within(card).getAllByRole('group', { name: /^Plank — set \d$/ })).toHaveLength(2)

    fireEvent.click(within(card).getByRole('button', { name: 'Remove set 2 of Plank' }))
    expect(within(card).getAllByRole('group', { name: /^Plank — set \d$/ })).toHaveLength(1)
    expect(within(card).queryByRole('button', { name: /^Remove set/ })).toBeNull()
  })

  it('reorders and removes exercises', async () => {
    await setup()
    await pickExercises('Barbell bench press', 'Plank')
    const order = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    expect(order()).toEqual(['Barbell bench press', 'Plank'])

    fireEvent.click(screen.getByRole('button', { name: 'Move Plank up' }))
    expect(order()).toEqual(['Plank', 'Barbell bench press'])
    expect(screen.getByRole('button', { name: 'Move Plank up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Barbell bench press down' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove Plank' }))
    expect(order()).toEqual(['Barbell bench press'])
  })

  it('saves the template with signed loads and rest, creating no workout', async () => {
    const { onSaved } = await setup()
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '  Push day  ' } })
    await pickExercises('Barbell bench press', 'Plank')
    fireEvent.change(within(setGroup('Barbell bench press', 1)).getByLabelText('Reps'), { target: { value: '8' } })
    fireEvent.change(within(setGroup('Barbell bench press', 1)).getByLabelText('Load (kg)'), { target: { value: '-10' } })
    fireEvent.change(within(exerciseCard('Barbell bench press')).getByLabelText('Rest after each set (sec)'), { target: { value: '120' } })
    fireEvent.click(within(exerciseCard('Barbell bench press')).getByRole('button', { name: 'Add set to Barbell bench press' }))
    fireEvent.change(within(setGroup('Barbell bench press', 2)).getByLabelText('Load (kg)'), { target: { value: '20' } })
    fireEvent.change(within(setGroup('Plank', 1)).getByLabelText('Duration (sec)'), { target: { value: '45' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const [template] = await savedTemplates()
    expect(template.name).toBe('Push day')
    expect(template.exercises.map((exercise) => [exercise.exerciseNameSnapshot, exercise.targetSets, exercise.defaultRestSeconds])).toEqual([
      ['Barbell bench press', [{ reps: 8, loadAdjustmentKg: -10 }, { reps: 8, loadAdjustmentKg: 20 }], 120],
      ['Plank', [{ durationSeconds: 45 }], undefined],
    ])
    expect(await repository.listWorkouts()).toEqual([])
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: template.id }))
  })

  it('saves blank targets as empty planned sets', async () => {
    const { onSaved } = await setup()
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Open' } })
    await pickExercises('Barbell bench press')
    fireEvent.click(within(exerciseCard('Barbell bench press')).getByRole('button', { name: 'Add set to Barbell bench press' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const [template] = await savedTemplates()
    expect(template.exercises[0].targetSets).toEqual([{}, {}])
  })

  it('names the exercise and set in an inline alert for an invalid target', async () => {
    await setup()
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Bad' } })
    await pickExercises('Barbell bench press')
    fireEvent.change(within(setGroup('Barbell bench press', 1)).getByLabelText('Reps'), { target: { value: '0' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Barbell bench press, set 1: enter reps from 1 to 10000.')
    expect(await savedTemplates()).toEqual([])
  })

  it('rejects a name over 80 characters', async () => {
    await setup()
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'x'.repeat(81) } })
    await pickExercises('Plank')
    fireEvent.change(within(setGroup('Plank', 1)).getByLabelText('Duration (sec)'), { target: { value: '30' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Template name must be at most 80 characters.')
  })

  it('files the template in the chosen folder', async () => {
    const { onSaved } = await setup({}, async () => { await repository.createTemplateFolder('5-day') })
    const folder = (await repository.listTemplateFolders())[0]
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: folder.id } })
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Day 1' } })
    await pickExercises('Plank')
    fireEvent.change(within(setGroup('Plank', 1)).getByLabelText('Duration (sec)'), { target: { value: '30' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect((await savedTemplates())[0].folderId).toBe(folder.id)
  })

  describe('New folder', () => {
    async function draftWithContent() {
      const result = await setup()
      fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Day 1' } })
      await pickExercises('Barbell bench press')
      fireEvent.change(within(setGroup('Barbell bench press', 1)).getByLabelText('Reps'), { target: { value: '8' } })
      fireEvent.change(within(exerciseCard('Barbell bench press')).getByLabelText('Rest after each set (sec)'), { target: { value: '90' } })
      return result
    }

    const openPrompt = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
      return screen.findByRole('dialog', { name: 'New folder' })
    }

    function expectDraftIntact() {
      expect(screen.getByLabelText('Template name')).toHaveValue('Day 1')
      expect(within(setGroup('Barbell bench press', 1)).getByLabelText('Reps')).toHaveValue(8)
      expect(within(exerciseCard('Barbell bench press')).getByLabelText('Rest after each set (sec)')).toHaveValue(90)
    }

    it('offers a New folder button next to the Folder select', async () => {
      await setup()

      const button = screen.getByRole('button', { name: 'New folder' })
      expect(button).toBeVisible()
      expect(button).toHaveAttribute('type', 'button')
    })

    it('creates a folder through the in-app prompt, selects it and keeps the draft', async () => {
      const { onSaved } = await draftWithContent()

      const dialog = await openPrompt()
      fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: '  Push  ' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create folder' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      const select = screen.getByLabelText('Folder')
      await waitFor(() => expect(within(select).getByRole('option', { name: 'Push' })).toBeVisible())
      const [folder] = await repository.listTemplateFolders()
      expect(folder.name).toBe('Push')
      await waitFor(() => expect(select).toHaveValue(folder.id))
      expect(within(select).getByRole('option', { name: 'Push' })).toBeVisible()
      expectDraftIntact()
      expect(screen.queryByRole('alert')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Save template' }))
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
      expect((await savedTemplates())[0].folderId).toBe(folder.id)
    })

    it('leaves everything unchanged when the prompt is cancelled', async () => {
      await draftWithContent()

      const dialog = await openPrompt()
      fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: 'Nope' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(await repository.listTemplateFolders()).toEqual([])
      expect(screen.getByLabelText('Folder')).toHaveValue('')
      expectDraftIntact()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('keeps the current folder selection when creation is cancelled', async () => {
      await setup({}, async () => { await repository.createTemplateFolder('5-day') })
      const [existing] = await repository.listTemplateFolders()
      fireEvent.change(screen.getByLabelText('Folder'), { target: { value: existing.id } })

      const dialog = await openPrompt()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(screen.getByLabelText('Folder')).toHaveValue(existing.id)
    })

    it('shows an error and keeps the draft when the name is blank', async () => {
      await draftWithContent()

      const dialog = await openPrompt()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create folder' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Folder name is required.')
      expect(await repository.listTemplateFolders()).toEqual([])
      expect(screen.getByLabelText('Folder')).toHaveValue('')
      expectDraftIntact()
    })

    it('shows an error for a name over 60 characters', async () => {
      await draftWithContent()

      const dialog = await openPrompt()
      fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: 'x'.repeat(61) } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create folder' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Folder name must be at most 60 characters.')
      expectDraftIntact()
    })

    it('shows a generic error when the repository fails, then clears it after a success', async () => {
      await draftWithContent()
      vi.spyOn(repository, 'createTemplateFolder').mockRejectedValueOnce(new Error('disk full'))

      fireEvent.change(within(await openPrompt()).getByLabelText('Folder name'), { target: { value: 'Push' } })
      fireEvent.click(screen.getByRole('button', { name: 'Create folder' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not create the folder.')
      expectDraftIntact()

      fireEvent.change(within(await openPrompt()).getByLabelText('Folder name'), { target: { value: 'Push' } })
      fireEvent.click(screen.getByRole('button', { name: 'Create folder' }))
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
      const [folder] = await repository.listTemplateFolders()
      expect(folder.name).toBe('Push')
      await waitFor(() => expect(screen.getByLabelText('Folder')).toHaveValue(folder.id))
    })
  })

  it('calls onCancel without saving', async () => {
    const { onCancel } = await setup()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(await savedTemplates()).toEqual([])
  })
})

describe('TemplateEditor — editing', () => {
  const stamp = '2026-01-01T00:00:00.000Z'
  const stored = (): WorkoutTemplate => ({
    id: 'tpl-1',
    name: 'Core routine',
    exercises: [{
      id: 'te-1', exerciseId: 'starter-plank', order: 0, exerciseNameSnapshot: 'Plank', measurementModeSnapshot: 'time',
      defaultRestSeconds: 75, targetSets: [{ durationSeconds: 45 }, { durationSeconds: 60 }],
    }],
    createdAt: stamp,
    updatedAt: stamp,
  })

  it('loads the stored template into the editor', async () => {
    await setup({ templateId: 'tpl-1' }, () => repository.saveTemplate(stored()))

    expect(screen.getByRole('heading', { level: 1, name: 'Edit template' })).toBeVisible()
    expect(screen.getByLabelText('Template name')).toHaveValue('Core routine')
    expect(within(setGroup('Plank', 1)).getByLabelText('Duration (sec)')).toHaveValue(45)
    expect(within(setGroup('Plank', 2)).getByLabelText('Duration (sec)')).toHaveValue(60)
    expect(within(exerciseCard('Plank')).getByLabelText('Rest after each set (sec)')).toHaveValue(75)
  })

  it('disables adding target sets at the limit and re-enables it after removal', async () => {
    const template = stored()
    template.exercises[0].targetSets = Array.from({ length: 49 }, () => ({ durationSeconds: 30 }))
    await setup({ templateId: template.id }, () => repository.saveTemplate(template))
    const card = within(exerciseCard('Plank'))
    const add = card.getByRole('button', { name: 'Add set to Plank' })
    expect(add).toBeEnabled()
    fireEvent.click(add)
    expect(add).toBeDisabled()
    expect(add).toHaveAccessibleDescription(/limit of 50 target sets/i)
    fireEvent.click(add)
    expect(card.getAllByRole('group', { name: /^Plank — set \d+$/ })).toHaveLength(50)
    fireEvent.click(card.getByRole('button', { name: 'Remove set 50 of Plank' }))
    expect(add).toBeEnabled()
  })

  it('warns about oversized legacy templates and renders only their first 50 sets', async () => {
    const template = stored()
    template.exercises[0].targetSets = Array.from({ length: 1_000 }, (_, index) => ({ durationSeconds: index + 1 }))
    await setup({ templateId: template.id }, async () => {
      await (await openWorkoutDatabase(databaseName)).put('templates', template)
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/Plank.*only the first 50/i)
    const card = within(exerciseCard('Plank'))
    expect(card.getAllByRole('group', { name: /^Plank — set \d+$/ })).toHaveLength(50)
    expect(within(setGroup('Plank', 50)).getByLabelText('Duration (sec)')).toHaveValue(50)
    expect((await repository.getTemplate(template.id))?.exercises[0].targetSets).toHaveLength(1_000)
  })

  it('updates the stored template instead of creating a copy', async () => {
    const { onSaved } = await setup({ templateId: 'tpl-1' }, () => repository.saveTemplate(stored()))
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Core v2' } })
    fireEvent.change(within(setGroup('Plank', 1)).getByLabelText('Duration (sec)'), { target: { value: '90' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const templates = await savedTemplates()
    expect(templates).toHaveLength(1)
    expect(templates[0]).toMatchObject({ id: 'tpl-1', name: 'Core v2' })
    expect(templates[0].exercises[0].targetSets).toEqual([{ durationSeconds: 90 }, { durationSeconds: 60 }])
  })

  it('shows loads in the user unit and keeps the stored kilograms when they are untouched', async () => {
    const template = stored()
    template.exercises = [{
      id: 'te-1', exerciseId: 'starter-barbell-bench-press', order: 0, exerciseNameSnapshot: 'Barbell bench press',
      measurementModeSnapshot: 'reps-load', targetSets: [{ reps: 5, loadAdjustmentKg: 45.359237 }],
    }]
    const { onSaved } = await setup({ templateId: 'tpl-1' }, async () => {
      await repository.saveLoadUnit('lb')
      await repository.saveTemplate(template)
    })
    expect(within(setGroup('Barbell bench press', 1)).getByLabelText('Load (lb)')).toHaveValue(100)

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect((await savedTemplates())[0].exercises[0].targetSets).toEqual([{ reps: 5, loadAdjustmentKg: 45.359237 }])
  })

  it('shows an alert when the template cannot be found', async () => {
    databaseName = `template-editor-${Date.now()}-${Math.random()}`
    repository = new WorkoutRepository(databaseName)
    render(<main className="app-shell"><TemplateEditor repository={repository} templateId="missing" onSaved={() => undefined} onCancel={() => undefined} /></main>)

    expect(await screen.findByRole('alert')).toHaveTextContent('That template could not be found.')
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible()
  })
})
