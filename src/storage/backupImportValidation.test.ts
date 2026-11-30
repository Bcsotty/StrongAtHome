import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BackupData, BackupFile } from '../domain/types'
import { BACKUP_RECORD_LIMITS } from './backup'
import { closeWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

const timestamp = '2026-10-26T12:00:00.000Z'
const dates = { createdAt: timestamp, updatedAt: timestamp }
let databaseName: string
let repository: WorkoutRepository

beforeEach(() => {
  databaseName = `backup-import-validation-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

function backup(data: Partial<BackupData>): BackupFile {
  return { app: 'strong-at-home', formatVersion: 3, exportedAt: timestamp, data: {
    exercises: [], workouts: [], workoutExercises: [], sets: [], templates: [], templateFolders: [], ...data,
  } }
}

it('counts unique merged folder IDs and rejects overflow before writing anything', async () => {
  const limit = BACKUP_RECORD_LIMITS.templateFolders
  const templateFolders = Array.from({ length: limit }, (_, order) => ({ ...dates, id: `folder-${order}`, name: 'Folder', order }))
  await repository.importBackup(backup({ templateFolders }), 'replace')
  const renamed = { ...templateFolders[0], name: 'Renamed' }
  await repository.importBackup(backup({ templateFolders: [renamed] }), 'merge')
  const before = (await repository.exportBackup()).data
  expect(before.templateFolders).toHaveLength(limit)
  expect(before.templateFolders).toContainEqual(renamed)

  const extra = { ...renamed, id: 'extra' }
  await expect(repository.importBackup(backup({ templateFolders: [{ ...renamed, name: 'Not saved' }, extra] }), 'merge'))
    .rejects.toThrow(`Merging would exceed the limit of ${limit} template folders. Use Replace or remove some folders first.`)
  expect((await repository.exportBackup()).data).toEqual(before)
  await repository.importBackup(backup({ templateFolders: [extra] }), 'replace')
  expect((await repository.exportBackup()).data.templateFolders).toEqual([extra])
})

it('checks the union of starter exercise IDs, not the sum of the two lists', async () => {
  const limit = BACKUP_RECORD_LIMITS.starterExerciseIds
  const ids = Array.from({ length: limit - 1 }, (_, i) => `starter-${i}`)
  const withStarters = (starterExerciseIds: string[]) => backup({ preferences: { id: 'app', loadUnit: 'lb', starterExerciseIds } })
  await repository.importBackup(withStarters(ids), 'replace')
  await repository.importBackup(withStarters([ids[0], 'new']), 'merge')
  await expect(repository.importBackup(withStarters(['overflow']), 'merge')).rejects.toThrow(`limit of ${limit} starter exercise IDs`)
  expect((await repository.exportBackup()).data.preferences?.starterExerciseIds).toEqual([...ids, 'new'])
})

it('counts catalog exercises whether or not they appear in a workout', async () => {
  const limit = BACKUP_RECORD_LIMITS.exercises
  const exercises = Array.from({ length: limit }, (_, i) => ({
    ...dates, id: `exercise-${i}`, name: 'Exercise', measurementMode: 'reps' as const, archived: false,
  }))
  await repository.importBackup(backup({ exercises }), 'replace')
  await expect(repository.importBackup(backup({ exercises: [{ ...exercises[0], id: 'extra' }] }), 'merge'))
    .rejects.toThrow(`limit of ${limit} exercises`)
  expect(await repository.getExercise('extra')).toBeUndefined()
})

const dayMs = 24 * 60 * 60 * 1000
const boundary = new Date(Date.parse(timestamp) + dayMs).toISOString()
const tooFar = new Date(Date.parse(timestamp) + dayMs + 1).toISOString()
const active = { ...dates, id: 'active', startedAt: timestamp }
const entry = { id: 'entry', workoutId: active.id, exerciseId: 'exercise', order: 0,
  exerciseNameSnapshot: 'Exercise', measurementModeSnapshot: 'reps' as const }
const checked = { ...dates, id: 'checked', workoutExerciseId: entry.id, order: 0, reps: 5, completedAt: timestamp }

it('rejects a workout started more than 24 hours ahead without replacing saved data', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(timestamp))
  await repository.importBackup(backup({ workouts: [{ ...active, startedAt: boundary }] }), 'replace')
  await expect(repository.importBackup(backup({ workouts: [{ ...active, startedAt: tooFar }] }), 'replace'))
    .rejects.toThrow('The in-progress workout start time cannot be more than 24 hours in the future.')
  expect((await repository.getActiveWorkout())?.startedAt).toBe(boundary)
})

it('checks completedAt against import time for a partial merge into the active workout', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(timestamp))
  await repository.importBackup(backup({ workouts: [active], workoutExercises: [entry], sets: [{ ...checked, completedAt: boundary }] }), 'replace')
  await expect(repository.importBackup(backup({ sets: [{ ...checked, completedAt: tooFar }] }), 'merge'))
    .rejects.toThrow('A set in the in-progress workout cannot be completed more than 24 hours in the future.')
  expect((await repository.listSets(entry.id))[0].completedAt).toBe(boundary)
})

it('keeps future-dated legacy history and ignores unrelated timestamps on planned rows', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(timestamp))
  const legacy = backup({ workouts: [{ ...active, startedAt: tooFar, completedAt: tooFar }], workoutExercises: [entry],
    sets: [{ ...checked, createdAt: tooFar, completedAt: undefined }] })
  await repository.importBackup({ ...legacy, formatVersion: 2 }, 'replace')
  expect((await repository.listSets(entry.id))[0].completedAt).toBe(tooFar)
  await repository.importBackup(backup({ workouts: [active], workoutExercises: [entry],
    sets: [{ ...checked, createdAt: tooFar, updatedAt: tooFar, completedAt: undefined }] }), 'replace')
  expect((await repository.listSets(entry.id))[0].completedAt).toBeUndefined()
})
