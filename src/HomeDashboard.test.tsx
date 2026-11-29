import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Workout, WorkoutTemplate } from './domain/types'
import { HomeDashboard } from './HomeDashboard'
import { closeWorkoutDatabase } from './storage/database'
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

const stamp = '2026-01-01T00:00:00.000Z'
const DAY = 86_400_000

function makeTemplate(id: string, name: string, exercises: Array<{ exerciseId: string; name: string; mode?: 'reps' | 'time' | 'reps-load'; sets?: number }>, folderId?: string): WorkoutTemplate {
  return {
    id, name, ...(folderId && { folderId }), createdAt: stamp, updatedAt: stamp,
    exercises: exercises.map((exercise, order) => ({
      id: `${id}-e${order}`, exerciseId: exercise.exerciseId, order, exerciseNameSnapshot: exercise.name,
      measurementModeSnapshot: exercise.mode ?? 'reps',
      targetSets: Array.from({ length: exercise.sets ?? 3 }, () => ({ reps: 8 })),
    })),
  }
}

const bench = { exerciseId: 'starter-barbell-bench-press', name: 'Barbell bench press', mode: 'reps-load' as const, sets: 4 }
const plank = { exerciseId: 'starter-plank', name: 'Plank', mode: 'time' as const, sets: 2 }

async function completedFromTemplate(templateId: string, daysAgo: number) {
  const completedAt = new Date(Date.now() - daysAgo * DAY).toISOString()
  const workout: Workout = {
    id: `done-${templateId}-${daysAgo}`, templateId, name: 'Done', startedAt: completedAt, completedAt, createdAt: completedAt, updatedAt: completedAt,
  }
  await repository.saveWorkout(workout)
}

async function setup(seed?: () => Promise<void>) {
  databaseName = `home-dashboard-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  await repository.ensureStarterExercises()
  await seed?.()
  const handlers = { onOpenWorkout: vi.fn(), onCreateTemplate: vi.fn(), onEditTemplate: vi.fn() }
  render(<main className="app-shell"><HomeDashboard repository={repository} {...handlers} /></main>)
  await screen.findByRole('heading', { name: 'Quick start' })
  await waitFor(() => expect(screen.queryByText('Loading templates…')).toBeNull())
  return handlers
}

const card = (name: string) => screen.getByRole('button', { name })
const menuFor = (name: string) => screen.getByRole('button', { name: `Actions for ${name}` })
const choose = async (menuName: string, item: string) => {
  fireEvent.click(menuFor(menuName))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}
const confirmDialog = async (name: RegExp, button: string) =>
  fireEvent.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: button }))

describe('Quick start (UAT-2, UAT-3)', () => {
  it('starts an empty workout with no name prompt, auto-named, and opens it', async () => {
    const { onOpenWorkout } = await setup()

    fireEvent.click(screen.getByRole('button', { name: 'Start an empty workout' }))

    await waitFor(() => expect(onOpenWorkout).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByLabelText(/workout name/i)).toBeNull()
    const [workout] = await repository.listWorkouts()
    expect(workout.name).toMatch(/^(Late night|Early morning|Morning|Afternoon|Evening|Night) workout$/)
    expect(workout.templateId).toBeUndefined()
  })

  it('offers Resume workout with the in-progress name instead when a workout is active', async () => {
    const { onOpenWorkout } = await setup(async () => { await repository.startOrResumeWorkout('Heavy day') })

    expect(screen.queryByRole('button', { name: 'Start an empty workout' })).toBeNull()
    expect(screen.getByText('Heavy day')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Resume workout' }))

    expect(onOpenWorkout).toHaveBeenCalledTimes(1)
    expect(await repository.listWorkouts()).toHaveLength(1)
  })
})

describe('Templates section (UAT-2)', () => {
  it('shows + Template and New folder, and an empty state with no templates', async () => {
    const { onCreateTemplate } = await setup()

    expect(screen.getByRole('heading', { name: 'Templates' })).toBeVisible()
    expect(screen.getByText(/no templates yet/i)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '+ Template' }))
    expect(onCreateTemplate).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'New folder' })).toBeVisible()
  })

  it('creates a folder from the in-app name prompt', async () => {
    await setup()

    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    const dialog = await screen.findByRole('dialog', { name: 'New folder' })
    fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: '5-day' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create folder' }))

    expect(await screen.findByRole('button', { name: '5-day (0)' })).toBeVisible()
    expect((await repository.listTemplateFolders()).map((folder) => folder.name)).toEqual(['5-day'])
  })

  it('shows an alert when a folder name is rejected', async () => {
    await setup()

    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'New folder' })).getByRole('button', { name: 'Create folder' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/folder name is required/i)
  })

  it('lists folders with their counts and unfiled templates under My templates (n)', async () => {
    await setup(async () => {
      const folder = await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Day 1', [bench], folder.id))
      await repository.saveTemplate(makeTemplate('b', 'Day 2', [plank], folder.id))
      await repository.saveTemplate(makeTemplate('c', 'Loose', [plank]))
    })

    expect(screen.getByRole('button', { name: '5-day (2)' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'My templates (1)' })).toBeVisible()
    const folderList = screen.getByRole('list', { name: '5-day templates' })
    expect(within(folderList).getAllByRole('listitem')).toHaveLength(2)
    expect(within(screen.getByRole('list', { name: 'My templates' })).getByRole('button', { name: 'Loose' })).toBeVisible()
  })

  it('collapses and expands a folder with its disclosure button', async () => {
    await setup(async () => {
      const folder = await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Day 1', [bench], folder.id))
    })
    const toggle = screen.getByRole('button', { name: '5-day (1)' })

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Day 1' })).toBeNull()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Day 1' })).toBeVisible()
  })

  it('shows the name, a snapshot summary, and Never for an unused template', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push day', [bench, plank])) })

    const item = screen.getByRole('listitem')
    expect(within(item).getByText('Push day')).toBeVisible()
    expect(within(item).getByText('Barbell bench press, Plank')).toBeVisible()
    expect(within(item).getByText('Last performed: Never')).toBeVisible()
  })

  it('shows the per-template last performed date, independent of other templates sharing exercises', async () => {
    await setup(async () => {
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench]))
      await repository.saveTemplate(makeTemplate('b', 'Push B', [bench]))
      await completedFromTemplate('a', 13)
    })

    const rowFor = (name: string) => screen.getByRole('button', { name }).closest('li') as HTMLElement
    expect(within(rowFor('Push A')).getByText('Last performed: 13 days ago')).toBeVisible()
    expect(within(rowFor('Push B')).getByText('Last performed: Never')).toBeVisible()
  })

  it('shows Today for a template completed just now and ignores an in-progress workout', async () => {
    await setup(async () => {
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench]))
      await repository.saveTemplate(makeTemplate('b', 'Push B', [plank]))
      await completedFromTemplate('a', 0)
      await repository.startWorkoutFromTemplate('b')
    })

    const rowFor = (name: string) => screen.getByRole('button', { name }).closest('li') as HTMLElement
    expect(within(rowFor('Push A')).getByText('Last performed: Today')).toBeVisible()
    expect(within(rowFor('Push B')).getByText('Last performed: Never')).toBeVisible()
  })
})

describe('"…" menus (UAT-2)', () => {
  it('gives each template its own menu button with haspopup and expanded state', async () => {
    await setup(async () => {
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench]))
      await repository.saveTemplate(makeTemplate('b', 'Push B', [plank]))
    })

    const trigger = menuFor('Push A')
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(menuFor('Push B')).not.toBe(trigger)

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit', 'Duplicate', 'Move to folder', 'Delete'])
  })

  it('closes the menu with Escape and returns focus to its button', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push A', [bench])) })
    fireEvent.click(menuFor('Push A'))

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Edit' }), { key: 'Escape' })

    expect(screen.queryByRole('menu')).toBeNull()
    expect(menuFor('Push A')).toHaveFocus()
  })

  it('opening a menu does not open the template preview', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push A', [bench])) })

    fireEvent.click(menuFor('Push A'))

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Template management (UAT-1)', () => {
  it('Edit opens the editor for that template', async () => {
    const { onEditTemplate } = await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push A', [bench])) })

    await choose('Push A', 'Edit')

    expect(onEditTemplate).toHaveBeenCalledWith('a')
  })

  it('Duplicate adds a copy that shows Never', async () => {
    await setup(async () => {
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench]))
      await completedFromTemplate('a', 1)
    })

    await choose('Push A', 'Duplicate')

    const copy = await screen.findByRole('button', { name: 'Push A (copy)' })
    expect(within(copy.closest('li') as HTMLElement).getByText('Last performed: Never')).toBeVisible()
    expect(await repository.listTemplates()).toHaveLength(2)
  })

  it('Move to folder files the template in the chosen folder, and can move it back', async () => {
    await setup(async () => {
      await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench]))
    })

    await choose('Push A', 'Move to folder')
    const sheet = await screen.findByRole('dialog', { name: 'Move Push A' })
    fireEvent.click(within(sheet).getByRole('button', { name: '5-day' }))

    expect(await screen.findByRole('button', { name: '5-day (1)' })).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await repository.getTemplate('a'))?.folderId).toBeDefined()

    await choose('Push A', 'Move to folder')
    const again = await screen.findByRole('dialog', { name: 'Move Push A' })
    expect(within(again).getByRole('button', { name: '5-day' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(within(again).getByRole('button', { name: 'My templates' }))

    await waitFor(async () => expect((await repository.getTemplate('a'))?.folderId).toBeUndefined())
  })

  it('Delete asks in an in-app dialog first, and deletes only after confirming', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push A', [bench])) })

    await choose('Push A', 'Delete')
    await confirmDialog(/delete the .push a. template/i, 'Cancel')
    expect(await repository.listTemplates()).toHaveLength(1)

    await choose('Push A', 'Delete')
    await confirmDialog(/delete the .push a. template/i, 'Delete template')

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Push A' })).toBeNull())
    expect(await repository.listTemplates()).toHaveLength(0)
  })
})

describe('Folder menu (UAT-2)', () => {
  const seedFolder = async () => {
    const folder = await repository.createTemplateFolder('5-day')
    await repository.saveTemplate(makeTemplate('a', 'Day 1', [bench], folder.id))
  }

  it('offers Rename and Delete', async () => {
    await setup(seedFolder)

    fireEvent.click(menuFor('folder 5-day'))

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Rename', 'Delete'])
  })

  it('renames the folder from the prompt', async () => {
    await setup(seedFolder)

    await choose('folder 5-day', 'Rename')
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder' })
    expect(within(dialog).getByLabelText('Folder name')).toHaveValue('5-day')
    fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: 'Push pull' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))

    expect(await screen.findByRole('button', { name: 'Push pull (1)' })).toBeVisible()
  })

  it('deleting a folder keeps its templates and moves them to My templates', async () => {
    await setup(seedFolder)

    await choose('folder 5-day', 'Delete')
    await confirmDialog(/delete the .5-day. folder/i, 'Delete folder')

    expect(await screen.findByRole('button', { name: 'My templates (1)' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /^5-day/ })).toBeNull()
    expect((await repository.getTemplate('a'))?.folderId).toBeUndefined()
    expect(await repository.listTemplateFolders()).toEqual([])
  })
})

describe('Template preview (UAT-4)', () => {
  const seed = async () => {
    await repository.saveTemplate(makeTemplate('a', 'Push A', [bench, plank]))
    await completedFromTemplate('a', 2)
  }

  it('opens a dialog titled with the template, with Close, Edit and the last performed date', async () => {
    const { onEditTemplate } = await setup(seed)

    fireEvent.click(card('Push A'))

    const dialog = await screen.findByRole('dialog', { name: 'Push A' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible()
    expect(within(dialog).getByText('Last performed: 2 days ago')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' }))
    expect(onEditTemplate).toHaveBeenCalledWith('a')
  })

  it('lists one "N × name" row per exercise with the body part, falling back to the measurement mode', async () => {
    await setup(async () => {
      await repository.saveTemplate(makeTemplate('a', 'Push A', [bench, plank, { exerciseId: 'deleted-exercise', name: 'Old move', mode: 'reps', sets: 1 }]))
    })

    fireEvent.click(card('Push A'))

    const rows = within(await screen.findByRole('list', { name: 'Exercises' })).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['4 × Barbell bench pressChest', '2 × PlankAbs', '1 × Old moveReps'])
  })

  it('shows Never for a template that has not been performed', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push A', [bench])) })

    fireEvent.click(card('Push A'))

    expect(within(await screen.findByRole('dialog')).getByText('Last performed: Never')).toBeVisible()
  })

  it('Start workout starts it from the template and opens it', async () => {
    const { onOpenWorkout } = await setup(seed)
    fireEvent.click(card('Push A'))

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Start workout' }))

    await waitFor(() => expect(onOpenWorkout).toHaveBeenCalledTimes(1))
    const active = await repository.getActiveWorkout()
    expect(active).toMatchObject({ templateId: 'a', name: 'Push A' })
    expect(await repository.listWorkoutExercises(active!.id)).toHaveLength(2)
  })

  it('replaces Start workout with Resume current workout and an explanation when one is in progress', async () => {
    const { onOpenWorkout } = await setup(async () => {
      await seed()
      await repository.startOrResumeWorkout('Already going')
    })
    fireEvent.click(card('Push A'))

    const dialog = await screen.findByRole('dialog', { name: 'Push A' })
    expect(within(dialog).queryByRole('button', { name: 'Start workout' })).toBeNull()
    expect(within(dialog).getByText(/already in progress/i)).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resume current workout' }))

    expect(onOpenWorkout).toHaveBeenCalledTimes(1)
    expect(await repository.listWorkouts()).toHaveLength(2) // the seeded completed one plus the active one
  })

  it('closes with Close and returns focus to the tapped card', async () => {
    await setup(seed)
    const opener = card('Push A')
    fireEvent.click(opener)

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })
})
