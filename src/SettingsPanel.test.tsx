import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadTextFile } from './download'
import { SettingsPanel } from './SettingsPanel'
import { nowIso } from './domain/ids'
import type { BackupFile, Exercise, ThemePreference } from './domain/types'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

vi.mock('./download', () => ({ downloadTextFile: vi.fn(async () => 'downloaded') }))

const downloadMock = vi.mocked(downloadTextFile)
const lastExportKey = 'strong-at-home-last-export'
const databaseNames: string[] = []

function createRepository(): WorkoutRepository {
  const name = `settings-ui-${Date.now()}-${Math.random()}`
  databaseNames.push(name)
  return new WorkoutRepository(name)
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  downloadMock.mockClear()
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'storage')
  for (const name of databaseNames.splice(0)) {
    await closeWorkoutDatabase(name)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
  }
})

function exercise(id: string, name: string): Exercise {
  const timestamp = nowIso()
  return { id, name, measurementMode: 'reps', archived: false, createdAt: timestamp, updatedAt: timestamp }
}

async function renderPanel(options: { theme?: ThemePreference; repository?: WorkoutRepository } = {}) {
  const repository = options.repository ?? createRepository()
  const onThemeChange = vi.fn()
  const onDataChanged = vi.fn()
  render(<SettingsPanel repository={repository} theme={options.theme ?? 'light'} onThemeChange={onThemeChange} onDataChanged={onDataChanged} />)
  await waitFor(() => expect(screen.getByLabelText('Load unit')).toBeEnabled())
  return { repository, onThemeChange, onDataChanged }
}

async function backupOf(...exercises: Exercise[]): Promise<BackupFile> {
  const source = createRepository()
  for (const item of exercises) await source.saveExercise(item)
  return source.exportBackup()
}

function chooseFile(text: string, name = 'backup.json') {
  const file = new File([text], name, { type: 'application/json' })
  fireEvent.change(screen.getByLabelText('Choose backup file'), { target: { files: [file] } })
  return file
}

async function exerciseIds(repository: WorkoutRepository): Promise<string[]> {
  return (await repository.exportBackup()).data.exercises.map(({ id }) => id).sort()
}

describe('SettingsPanel preferences', () => {
  it('renders the page title and sections', async () => {
    await renderPanel()
    expect(screen.getByRole('heading', { level: 1, name: /settings/i })).toBeInTheDocument()
    for (const name of ['Preferences', 'Backup & export', 'Your data']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
  })

  it('persists the load unit when it changes', async () => {
    const { repository } = await renderPanel()
    fireEvent.change(screen.getByLabelText('Load unit'), { target: { value: 'lb' } })
    await waitFor(async () => expect((await repository.getPreferences()).loadUnit).toBe('lb'))
  })

  it('shows the saved preferences on load', async () => {
    const repository = createRepository()
    await repository.saveLoadUnit('lb')
    await repository.saveDefaultRestSeconds(75)
    await renderPanel({ repository })
    await waitFor(() => expect(screen.getByLabelText('Load unit')).toHaveValue('lb'))
    expect(screen.getByLabelText(/default rest/i)).toHaveValue('75')
  })

  it.each(['-5', '1.5', 'abc', ''])('rejects the invalid default rest value %j and saves nothing', async (value) => {
    const { repository } = await renderPanel()
    fireEvent.change(screen.getByLabelText(/default rest/i), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: /save rest time/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/whole number/i)
    expect(screen.getByLabelText(/default rest/i)).toHaveAttribute('aria-invalid', 'true')
    expect((await repository.getPreferences()).defaultRestSeconds).toBeUndefined()
  })

  it('persists a valid default rest value', async () => {
    const { repository } = await renderPanel()
    fireEvent.change(screen.getByLabelText(/default rest/i), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: /save rest time/i }))
    expect(await screen.findByText(/default rest saved/i)).toBeInTheDocument()
    expect((await repository.getPreferences()).defaultRestSeconds).toBe(90)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reflects the current theme and reports changes', async () => {
    const { onThemeChange } = await renderPanel({ theme: 'light' })
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(onThemeChange).toHaveBeenCalledWith('dark')
  })
})

describe('SettingsPanel export', () => {
  it('downloads a parseable JSON backup and records the export time', async () => {
    const repository = createRepository()
    await repository.saveExercise(exercise('ex-1', 'Push-up'))
    await renderPanel({ repository })
    expect(screen.getByText(/no backup yet/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Download backup (JSON)' }))

    await waitFor(() => expect(downloadMock).toHaveBeenCalledTimes(1))
    const [fileName, text, mimeType] = downloadMock.mock.calls[0]
    expect(fileName).toMatch(/^strong-at-home-backup-\d{4}-\d{2}-\d{2}\.json$/)
    expect(mimeType).toBe('application/json')
    const parsed = JSON.parse(text) as BackupFile
    expect(parsed.app).toBe('strong-at-home')
    expect(parsed.data.exercises.map(({ id }) => id)).toEqual(['ex-1'])
    expect(await screen.findByRole('status')).toHaveTextContent(fileName)
    expect(Date.parse(localStorage.getItem(lastExportKey) ?? '')).not.toBeNaN()
    expect(screen.getByText(/last backup:/i)).toBeInTheDocument()
    expect(screen.queryByText(/no backup yet/i)).toBeNull()
  })

  it('downloads a CSV with a UTF-8 byte order mark and header row', async () => {
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Download workout history (CSV)' }))

    await waitFor(() => expect(downloadMock).toHaveBeenCalledTimes(1))
    const [fileName, text, mimeType] = downloadMock.mock.calls[0]
    expect(fileName).toMatch(/^strong-at-home-workouts-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(mimeType).toMatch(/^text\/csv/)
    expect(text.startsWith('\uFEFFWorkout date,Workout name')).toBe(true)
    expect(await screen.findByRole('status')).toHaveTextContent(fileName)
  })

  it('stays quiet when the user dismisses the share sheet', async () => {
    downloadMock.mockResolvedValueOnce('cancelled')
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Download backup (JSON)' }))
    await waitFor(() => expect(downloadMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download backup (JSON)' })).toBeEnabled())
    expect(screen.queryByRole('status')).toBeNull()
    expect(localStorage.getItem(lastExportKey)).toBeNull()
  })

  it('shows an error when the export fails', async () => {
    downloadMock.mockRejectedValueOnce(new Error('disk full'))
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Download backup (JSON)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not create the file/i)
  })

  it('reminds the user when the last backup is over a week old', async () => {
    localStorage.setItem(lastExportKey, new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString())
    await renderPanel()
    expect(screen.getByText(/last backup:/i)).toBeInTheDocument()
    expect(screen.getByText(/more than a week/i)).toBeInTheDocument()
  })

  it('does not nag when the last backup is recent', async () => {
    localStorage.setItem(lastExportKey, new Date().toISOString())
    await renderPanel()
    expect(screen.getByText(/last backup:/i)).toBeInTheDocument()
    expect(screen.queryByText(/more than a week/i)).toBeNull()
  })

  it('encourages a first backup when none exists', async () => {
    await renderPanel()
    expect(screen.getByText(/no backup yet/i)).toBeInTheDocument()
    expect(screen.getByText(/download a backup/i)).toBeInTheDocument()
  })
})

describe('SettingsPanel import', () => {
  it('accepts only JSON files', async () => {
    await renderPanel()
    expect(screen.getByLabelText('Choose backup file')).toHaveAttribute('accept', 'application/json,.json')
  })

  it('shows an error for an invalid file and changes nothing', async () => {
    const repository = createRepository()
    await repository.saveExercise(exercise('local', 'Local exercise'))
    const { onDataChanged } = await renderPanel({ repository })

    chooseFile('{"app":"something-else"}')

    expect(await screen.findByRole('alert')).toHaveTextContent(/not a strong-at-home backup/i)
    expect(screen.queryByRole('button', { name: /merge/i })).toBeNull()
    expect(await exerciseIds(repository)).toEqual(['local'])
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('shows an error for text that is not JSON', async () => {
    await renderPanel()
    chooseFile('not json at all')
    expect(await screen.findByRole('alert')).toHaveTextContent(/not valid json/i)
  })

  it('rejects files over 20 MB without reading them', async () => {
    await renderPanel()
    const file = new File(['{}'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 + 1 })
    const textSpy = vi.spyOn(file, 'text')
    fireEvent.change(screen.getByLabelText('Choose backup file'), { target: { files: [file] } })
    expect(await screen.findByRole('alert')).toHaveTextContent(/20 MB/)
    expect(textSpy).not.toHaveBeenCalled()
  })

  it('previews counts, export date and conflicts before importing', async () => {
    const shared = exercise('shared', 'Shared')
    const backup = await backupOf(shared, exercise('only-in-backup', 'Backup only'))
    const repository = createRepository()
    await repository.saveExercise(shared)
    await renderPanel({ repository })

    chooseFile(JSON.stringify(backup))

    const preview = await screen.findByRole('region', { name: /import preview/i })
    expect(within(preview).getByText('Exercises').parentElement).toHaveTextContent(/Exercises\s*2/)
    expect(within(preview).getByText('Workouts').parentElement).toHaveTextContent(/Workouts\s*0/)
    expect(within(preview).getByText('Sets').parentElement).toHaveTextContent(/Sets\s*0/)
    expect(within(preview).getByText(/1 matching record/i)).toBeInTheDocument()
    expect(within(preview).getByText(/exported/i)).toBeInTheDocument()
    expect(within(preview).getByRole('button', { name: /merge/i })).toBeInTheDocument()
    expect(within(preview).getByRole('button', { name: /replace all/i })).toBeInTheDocument()
    expect(within(preview).getByText(/matching records are replaced by the backup/i)).toBeInTheDocument()
    expect(within(preview).getByText(/deletes everything on this device first/i)).toBeInTheDocument()
    // Nothing is imported until a choice is made.
    expect(await exerciseIds(repository)).toEqual(['shared'])
  })

  it('cancel clears the preview without importing', async () => {
    const backup = await backupOf(exercise('b', 'B'))
    const repository = createRepository()
    await renderPanel({ repository })
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

    expect(screen.queryByRole('region', { name: /import preview/i })).toBeNull()
    expect(await exerciseIds(repository)).toEqual([])
  })

  it('merge keeps existing data, adds backup data and notifies the app', async () => {
    const backup = await backupOf(exercise('from-backup', 'From backup'))
    const repository = createRepository()
    await repository.saveExercise(exercise('local', 'Local'))
    const { onDataChanged } = await renderPanel({ repository })
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })

    fireEvent.click(screen.getByRole('button', { name: /^merge/i }))

    expect(await screen.findByText(/backup imported/i)).toBeInTheDocument()
    expect(await exerciseIds(repository)).toEqual(['from-backup', 'local'])
    expect(onDataChanged).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region', { name: /import preview/i })).toBeNull()
    expect(screen.getByLabelText('Choose backup file')).toHaveValue('')
  })

  it('replace does nothing when the confirmation is declined', async () => {
    const backup = await backupOf(exercise('from-backup', 'From backup'))
    const repository = createRepository()
    await repository.saveExercise(exercise('local', 'Local'))
    const { onDataChanged } = await renderPanel({ repository })
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })

    fireEvent.click(screen.getByRole('button', { name: /replace all/i }))
    const dialog = await screen.findByRole('dialog', { name: /replace all data/i })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await exerciseIds(repository)).toEqual(['local'])
    expect(onDataChanged).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: /import preview/i })).toBeInTheDocument()
  })

  it('replace deletes existing data once confirmed', async () => {
    const backup = await backupOf(exercise('from-backup', 'From backup'))
    const repository = createRepository()
    await repository.saveExercise(exercise('local', 'Local'))
    const { onDataChanged } = await renderPanel({ repository })
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })

    fireEvent.click(screen.getByRole('button', { name: /replace all/i }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /replace all data/i })).getByRole('button', { name: 'Replace all' }))

    expect(await screen.findByText(/backup imported/i)).toBeInTheDocument()
    expect(await exerciseIds(repository)).toEqual(['from-backup'])
    expect(onDataChanged).toHaveBeenCalledTimes(1)
  })

  it('reports a failed import and states that nothing changed', async () => {
    const backup = await backupOf(exercise('from-backup', 'From backup'))
    const repository = createRepository()
    await repository.saveExercise(exercise('local', 'Local'))
    const { onDataChanged } = await renderPanel({ repository })
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })
    vi.spyOn(repository, 'importBackup').mockRejectedValue(new Error('Cannot import: only one in-progress workout is allowed.'))

    fireEvent.click(screen.getByRole('button', { name: /^merge/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/only one in-progress workout/i)
    expect(alert).toHaveTextContent(/no data was changed/i)
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('never logs backup contents', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const backup = await backupOf(exercise('secret-id', 'Secret exercise'))
    await renderPanel()
    chooseFile(JSON.stringify(backup))
    await screen.findByRole('region', { name: /import preview/i })
    expect(log).not.toHaveBeenCalled()
  })
})

describe('SettingsPanel your data', () => {
  it('explains local-only storage and shows counts', async () => {
    const repository = createRepository()
    await repository.saveExercise(exercise('a', 'A'))
    await repository.saveExercise(exercise('b', 'B'))
    const workout = await repository.startOrResumeWorkout('Session')
    await repository.completeWorkout(workout.id)
    await renderPanel({ repository })

    const section = screen.getByRole('heading', { level: 2, name: 'Your data' }).closest('section') as HTMLElement
    expect(within(section).getByText(/only in this browser on this device/i)).toBeInTheDocument()
    expect(within(section).getByText(/not synced/i)).toBeInTheDocument()
    expect(within(section).getByText(/add to home screen/i)).toBeInTheDocument()
    await waitFor(() => expect(within(section).getByText('Exercises').parentElement).toHaveTextContent(/Exercises\s*2/))
    expect(within(section).getByText('Workouts').parentElement).toHaveTextContent(/Workouts\s*1/)
  })

  it('hides the persistence button when storage persistence is unsupported', async () => {
    await renderPanel()
    expect(screen.queryByRole('button', { name: /keep data on this device/i })).toBeNull()
    expect(screen.getByText(/does not support/i)).toBeInTheDocument()
  })

  it('shows storage usage and requests persistent storage', async () => {
    const persist = vi.fn(async () => true)
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { estimate: vi.fn(async () => ({ usage: 2 * 1024 * 1024, quota: 1024 * 1024 * 1024 })), persist, persisted: vi.fn(async () => false) },
    })
    await renderPanel()

    expect(await screen.findByText(/2\.0 MB/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /keep data on this device/i }))

    expect(await screen.findByText(/protected from automatic clean-up/i)).toBeInTheDocument()
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('reports when the browser declines persistent storage', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: vi.fn(async () => false), persisted: vi.fn(async () => false) },
    })
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /keep data on this device/i }))
    expect(await screen.findByText(/did not grant/i)).toBeInTheDocument()
  })
})
