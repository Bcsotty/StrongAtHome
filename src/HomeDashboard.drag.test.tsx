import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkoutTemplate } from './domain/types'
import { HomeDashboard } from './HomeDashboard'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

/** Drag-and-drop of template cards between folders (UAT round 2, #11). Pointer events + injected hit-testing. */

let databaseName = ''
let repository: WorkoutRepository
let hovered: Element | null = null
const HOLD_MS = 350

beforeEach(() => {
  hovered = null
  // jsdom has no elementFromPoint; the hook reads it lazily from `document`.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => hovered })
})

afterEach(async () => {
  cleanup()
  Reflect.deleteProperty(document, 'elementFromPoint')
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
})

const stamp = '2026-01-01T00:00:00.000Z'
const makeTemplate = (id: string, name: string, folderId?: string): WorkoutTemplate => ({
  id, name, ...(folderId && { folderId }), createdAt: stamp, updatedAt: stamp,
  exercises: [{
    id: `${id}-e0`, exerciseId: 'starter-plank', order: 0, exerciseNameSnapshot: 'Plank', measurementModeSnapshot: 'time', targetSets: [{ durationSeconds: 30 }],
  }],
})

async function setup(seed: () => Promise<void>) {
  databaseName = `home-dnd-${Date.now()}-${Math.random()}`
  repository = new WorkoutRepository(databaseName)
  await repository.ensureStarterExercises()
  await seed()
  const onEditTemplate = vi.fn()
  render(<main className="app-shell"><HomeDashboard repository={repository} onOpenWorkout={vi.fn()} onCreateTemplate={vi.fn()} onEditTemplate={onEditTemplate} /></main>)
  await screen.findByRole('heading', { name: 'Quick start' })
  await waitFor(() => expect(screen.queryByText('Loading templates…')).toBeNull())
}

const cardButton = (name: string) => screen.getByRole('button', { name })
const section = (toggleName: string) => screen.getByRole('button', { name: toggleName }).closest('section') as HTMLElement
const press = (name: string) => fireEvent.pointerDown(cardButton(name), { clientX: 40, clientY: 400, pointerId: 7, button: 0, pointerType: 'touch' })
const lift = async (name: string) => {
  press(name)
  await waitFor(() => expect(document.querySelector('[data-drag-ghost]')).not.toBeNull(), { timeout: HOLD_MS * 4 })
}
const dragOver = (target: Element) => { hovered = target; fireEvent.pointerMove(document, { clientX: 60, clientY: 200, pointerId: 7 }) }
const release = () => fireEvent.pointerUp(document, { pointerId: 7 })

describe('Dragging a template between folders', () => {
  it('lifts a card on long press with a ghost, highlights the hovered folder with a text cue, and moves it on drop', async () => {
    await setup(async () => {
      await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push day'))
    })
    expect(document.querySelector('[data-drag-ghost]')).toBeNull()

    await lift('Push day')
    const folder = section('5-day (0)')
    expect(folder).toHaveAttribute('data-drop-state', 'available')
    expect(within(folder).getByText('Drop here')).toBeInTheDocument()
    expect(document.querySelector('.template-card[data-lifted]')).not.toBeNull()

    dragOver(within(folder).getByRole('button', { name: '5-day (0)' }))
    expect(folder).toHaveAttribute('data-drop-state', 'target')
    expect(within(folder).getByText('Release to move here')).toBeInTheDocument()

    release()

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Moved Push day to 5-day'))
    expect(screen.getByRole('button', { name: '5-day (1)' })).toBeVisible()
    expect((await repository.getTemplate('a'))?.folderId).toBeDefined()
    expect(document.querySelector('[data-drag-ghost]')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('drops onto a collapsed folder', async () => {
    await setup(async () => {
      await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push day'))
    })
    fireEvent.click(screen.getByRole('button', { name: '5-day (0)' }))
    expect(screen.getByRole('button', { name: '5-day (0)' })).toHaveAttribute('aria-expanded', 'false')

    await lift('Push day')
    dragOver(section('5-day (0)'))
    release()

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Moved Push day to 5-day'))
    expect((await repository.getTemplate('a'))?.folderId).toBeDefined()
  })

  it('moves a filed template back to My templates, which appears as a drop zone even when it has no templates', async () => {
    let folderId = ''
    await setup(async () => {
      folderId = (await repository.createTemplateFolder('5-day')).id
      await repository.saveTemplate(makeTemplate('a', 'Push day', folderId))
    })
    expect(screen.queryByRole('button', { name: /My templates/ })).toBeNull()

    await lift('Push day')
    const unfiled = section('My templates (0)')
    expect(unfiled).toHaveAttribute('data-drop-folder-id', '')
    expect(within(unfiled).getByText('No templates outside folders.')).toBeInTheDocument()
    dragOver(unfiled)
    expect(unfiled).toHaveAttribute('data-drop-state', 'target')
    release()

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Moved Push day to My templates'))
    expect(screen.getByRole('button', { name: 'My templates (1)' })).toBeVisible()
    expect((await repository.getTemplate('a'))?.folderId).toBeUndefined()
  })

  it('removes the empty My templates zone again once the drag ends', async () => {
    await setup(async () => {
      const folder = await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push day', folder.id))
    })
    await lift('Push day')
    expect(screen.getByRole('button', { name: 'My templates (0)' })).toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByRole('button', { name: /My templates/ })).toBeNull())
  })

  it('cancels when dropped on the template\'s current folder, outside any target, or after Escape', async () => {
    let folderId = ''
    await setup(async () => {
      folderId = (await repository.createTemplateFolder('5-day')).id
      await repository.createTemplateFolder('Other')
      await repository.saveTemplate(makeTemplate('a', 'Push day', folderId))
    })
    const move = vi.spyOn(repository, 'moveTemplateToFolder')

    await lift('Push day')
    dragOver(section('5-day (1)'))
    expect(section('5-day (1)')).toHaveAttribute('data-drop-state', 'origin')
    release()

    await lift('Push day')
    dragOver(document.body)
    expect(section('Other (0)')).toHaveAttribute('data-drop-state', 'available')
    release()

    await lift('Push day')
    dragOver(section('Other (0)'))
    fireEvent.keyDown(document, { key: 'Escape' })
    release()

    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    expect(move).not.toHaveBeenCalled()
    expect((await repository.getTemplate('a'))?.folderId).toBe(folderId)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('a completed drag does not open the preview, but tapping a card still does', async () => {
    await setup(async () => {
      await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push day'))
    })
    await lift('Push day')
    dragOver(section('5-day (0)'))
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: '5-day (1)' })).toBeVisible())

    fireEvent.click(cardButton('Push day'))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(cardButton('Push day'))
    expect(await screen.findByRole('dialog', { name: 'Push day' })).toBeVisible()
  })

  it('moving the pointer before the long press cancels, leaving scrolling and tap-to-preview alone', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push day')) })
    press('Push day')
    fireEvent.pointerMove(document, { clientX: 40, clientY: 440, pointerId: 7 })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, HOLD_MS + 100)) })
    expect(document.querySelector('[data-drag-ghost]')).toBeNull()
    release()

    fireEvent.click(cardButton('Push day'))
    expect(await screen.findByRole('dialog', { name: 'Push day' })).toBeVisible()
  })

  it('keeps the accessible "Move to folder" path working and unchanged', async () => {
    await setup(async () => {
      await repository.createTemplateFolder('5-day')
      await repository.saveTemplate(makeTemplate('a', 'Push day'))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Push day' }))
    expect(screen.getByRole('menu', { name: 'Actions for Push day' })).toBeVisible()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }))
    const sheet = await screen.findByRole('dialog', { name: 'Move Push day' })
    fireEvent.click(within(sheet).getByRole('button', { name: '5-day' }))
    expect(await screen.findByRole('button', { name: '5-day (1)' })).toBeVisible()
  })

  it('does not start a drag from the card\'s "…" menu', async () => {
    await setup(async () => { await repository.saveTemplate(makeTemplate('a', 'Push day')) })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for Push day' }), { clientX: 40, clientY: 400, pointerId: 7, button: 0, pointerType: 'touch' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, HOLD_MS + 100)) })
    expect(document.querySelector('[data-drag-ghost]')).toBeNull()
    release()
  })
})
