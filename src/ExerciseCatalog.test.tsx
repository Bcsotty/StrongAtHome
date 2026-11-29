import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'
import { starterExercises } from './domain/starterExercises'
import { bodyPartCategories } from './domain/bodyParts'
import type { Exercise } from './domain/types'

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  if (!databaseName) return
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

async function renderCatalog(seed: Exercise[] = []) {
  databaseName = `catalog-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  await Promise.all(seed.map((item) => repository.saveExercise(item)))
  const { ExerciseCatalog } = await import('./ExerciseCatalog')
  return render(<ExerciseCatalog repository={repository} />)
}

describe('ExerciseCatalog', () => {
  it('creates an exercise with a measurement mode and optional labels', async () => {
    await renderCatalog()
    fireEvent.click(await screen.findByRole('button', { name: /add exercise/i }))
    fireEvent.change(screen.getByLabelText(/exercise name/i), { target: { value: 'Assisted pull-up' } })
    fireEvent.click(screen.getByRole('radio', { name: /reps \+ load/i }))
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('combobox', { name: /body part/i }), { target: { value: 'Quads' } })
    fireEvent.change(screen.getByLabelText(/^equipment$/i), { target: { value: 'Dumbell' } })
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    expect(await screen.findByRole('heading', { name: 'Assisted pull-up' })).toBeTruthy()
    const saved = await repository.listExercises()
    expect(saved).toHaveLength(starterExercises.length + 1)
    const created = saved.find((item) => item.name === 'Assisted pull-up')
    expect(created?.measurementMode).toBe('reps-load')
    expect(created?.category).toBe('Quads')
    expect(created?.equipment).toBe('Dumbell')
  })

  it('shows actionable validation and does not save a blank name', async () => {
    await renderCatalog()
    fireEvent.click(await screen.findByRole('button', { name: /add exercise/i }))
    fireEvent.click(screen.getByRole('button', { name: /save exercise/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/exercise name is required/i)
    expect(await repository.listExercises()).toHaveLength(starterExercises.length)
  })

  it('adds starter movements without overwriting existing user data', async () => {
    const custom: Exercise = {
      id: 'my-movement',
      name: 'My custom movement',
      measurementMode: 'time',
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await renderCatalog([custom])

    expect(await screen.findByRole('heading', { name: 'My custom movement' })).toBeTruthy()
    const saved = await repository.listExercises()
    expect(saved).toHaveLength(starterExercises.length + 1)
    expect(saved.find(({ id }) => id === custom.id)).toEqual(custom)
    expect(saved.some(({ name }) => name === 'Barbell bench press')).toBe(true)
  })

  it('does not reinsert a starter movement after the user removes it', async () => {
    await renderCatalog()
    const starter = (await repository.listExercises()).find(({ name }) => name === 'Push-up')!
    await repository.deleteExercise(starter.id)

    expect(await repository.ensureStarterExercises()).toBe(false)
    expect(await repository.getExercise(starter.id)).toBeUndefined()
  })

  it('searches and archives without deleting the exercise', async () => {
    const item: Exercise = {
      id: 'squat-1',
      name: 'My unique test squat',
      measurementMode: 'reps',
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await renderCatalog([item])
    fireEvent.change(await screen.findByRole('searchbox', { name: /search exercises/i }), { target: { value: 'unique' } })
    const card = await screen.findByRole('listitem')
    expect(within(card).getByRole('heading', { name: 'My unique test squat' })).toBeTruthy()

    fireEvent.click(within(card).getByRole('button', { name: 'Archive' }))
    await waitFor(() => expect(repository.listExercises()).resolves.toHaveLength(starterExercises.length))
    fireEvent.click(screen.getByLabelText(/show archived/i))
    expect(await screen.findByText('Archived')).toBeTruthy()
    expect((await repository.listExercises(true)).find(({ id }) => id === item.id)?.archived).toBe(true)
  })

  it('stores the preferred load unit in IndexedDB', async () => {
    await renderCatalog()
    fireEvent.change(screen.getByRole('combobox', { name: /preferred load unit/i }), { target: { value: 'lb' } })

    await waitFor(async () => expect((await repository.getPreferences()).loadUnit).toBe('lb'))
  })

  it('offers only the supported equipment labels', async () => {
    await renderCatalog()
    fireEvent.click(await screen.findByRole('button', { name: /add exercise/i }))
    const equipment = screen.getByLabelText(/^equipment$/i)
    expect(within(equipment).getByRole('option', { name: 'Dumbell' })).toBeTruthy()
    expect(within(equipment).getByRole('option', { name: 'Barbell' })).toBeTruthy()
    expect(within(equipment).getByRole('option', { name: 'Bodyweight' })).toBeTruthy()
  })

  it('offers all body-part categories in the editor and catalog filter', async () => {
    await renderCatalog()
    const categoryFilter = screen.getByRole('combobox', { name: /filter by body part/i })
    for (const category of bodyPartCategories) {
      expect(within(categoryFilter).getByRole('option', { name: category })).toBeTruthy()
    }

    fireEvent.click(screen.getByRole('button', { name: /add exercise/i }))
    const categorySelect = screen.getByRole('combobox', { name: /^body part$/i })
    for (const category of bodyPartCategories) {
      expect(within(categorySelect).getByRole('option', { name: category })).toBeTruthy()
    }
  })

  it('filters starter movements by body part', async () => {
    await renderCatalog()
    fireEvent.change(screen.getByRole('combobox', { name: /filter by body part/i }), { target: { value: 'Quads' } })

    expect(await screen.findByRole('heading', { name: 'Bodyweight squat' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Push-up' })).toBeNull()
  })
})
