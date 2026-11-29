import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Exercise, TemplateInput, Workout } from '../domain/types'
import { MAX_DURATION_SECONDS, MAX_LOAD_ADJUSTMENT_KG, MAX_REPS, MAX_REST_SECONDS } from '../domain/validation'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

const timestamp = '2026-01-01T00:00:00.000Z'
const timestamps = { createdAt: timestamp, updatedAt: timestamp }
const press: Exercise = { ...timestamps, id: 'press', name: 'Bench press', measurementMode: 'reps-load', archived: false }
const plank: Exercise = { ...timestamps, id: 'plank', name: 'Plank', measurementMode: 'time', archived: false }
const input: TemplateInput = {
  name: '  Strength  ',
  exercises: [
    { exerciseId: plank.id, targetSets: [{ durationSeconds: 30 }] },
    { exerciseId: press.id, targetSets: [{ reps: 8, loadAdjustmentKg: 20, restSecondsAfter: 35 }], defaultRestSeconds: 45 },
  ],
}
let databaseName: string
let repository: WorkoutRepository

beforeEach(async () => {
  databaseName = `templates-test-${crypto.randomUUID()}`
  repository = new WorkoutRepository(databaseName)
  await Promise.all([repository.saveExercise(press), repository.saveExercise(plank)])
})

afterEach(async () => {
  await closeWorkoutDatabase(databaseName)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
})

describe('standalone templates', () => {
  it('creates a trimmed template whose ordered exercises use catalog snapshots, without a workout', async () => {
    const template = await repository.createTemplate(input)

    expect(await repository.getTemplate(template.id)).toEqual(template)
    expect(template.name).toBe('Strength')
    expect(template.exercises).toMatchObject([
      { ...input.exercises[0], order: 0, exerciseNameSnapshot: 'Plank', measurementModeSnapshot: 'time' },
      { ...input.exercises[1], order: 1, exerciseNameSnapshot: 'Bench press', measurementModeSnapshot: 'reps-load' },
    ])
    expect(await repository.listWorkouts()).toEqual([])
  })

  it('updates a template in place, keeping createdAt and refreshing snapshots from the catalog', async () => {
    const template = await repository.createTemplate(input)
    await repository.saveExercise({ ...press, name: 'Pause press', measurementMode: 'reps' })
    const folder = await repository.createTemplateFolder('Lifts')
    const exercises = [{ exerciseId: press.id, targetSets: [{ reps: 5 }] }, input.exercises[0]]
    const updated = await repository.updateTemplate(template.id, { name: '  B day ', folderId: folder.id, exercises })

    expect(updated).toMatchObject({ id: template.id, createdAt: template.createdAt, name: 'B day', folderId: folder.id })
    expect(updated.exercises).toMatchObject([
      { ...exercises[0], order: 0, exerciseNameSnapshot: 'Pause press', measurementModeSnapshot: 'reps' },
      { ...exercises[1], order: 1 },
    ])
    expect(await repository.getTemplate(template.id)).toEqual(updated)
    await expect(repository.updateTemplate('missing', input)).rejects.toThrow(/template not found/i)
  })

  it('duplicates a template and its targets in the same folder', async () => {
    const folder = await repository.createTemplateFolder('Lifts')
    const template = await repository.createTemplate({ ...input, folderId: folder.id })
    const copy = await repository.duplicateTemplate(template.id)

    expect(copy).toMatchObject({ name: 'Strength (copy)', folderId: folder.id })
    expect(copy.id).not.toBe(template.id)
    expect(copy.exercises).toMatchObject(input.exercises)
    expect(await repository.getTemplate(copy.id)).toEqual(copy)
    await expect(repository.duplicateTemplate('missing')).rejects.toThrow(/template not found/i)
  })

  it('preserves the copy suffix by truncating an 80-character template name', async () => {
    const name = 'x'.repeat(80)
    const template = await repository.createTemplate({ ...input, name })
    expect((await repository.duplicateTemplate(template.id)).name).toBe(`${'x'.repeat(73)} (copy)`)
  })

  it('moves a template into a folder and back to unfiled', async () => {
    const folder = await repository.createTemplateFolder('Lifts')
    const template = await repository.createTemplate(input)
    await repository.moveTemplateToFolder(template.id, folder.id)
    expect((await repository.getTemplate(template.id))?.folderId).toBe(folder.id)
    await expect(repository.moveTemplateToFolder(template.id, 'missing')).rejects.toThrow(/folder.*not found/i)
    expect((await repository.getTemplate(template.id))?.folderId).toBe(folder.id)
    await repository.moveTemplateToFolder(template.id, undefined)
    expect(await repository.getTemplate(template.id)).not.toHaveProperty('folderId')
  })

  it.each<[string, Partial<TemplateInput>, RegExp]>([
    ['blank name', { name: '   ' }, /template name.*required/i],
    ['long name', { name: 'x'.repeat(81) }, /80 characters/i],
    ['missing exercises', { exercises: [] }, /at least one exercise/i],
    ['missing sets', { exercises: [{ ...input.exercises[0], targetSets: [] }] }, /at least one target set/i],
    ['duplicate catalog IDs', { exercises: [input.exercises[0], input.exercises[0]] }, /duplicate|already/i],
    ['missing catalog exercise', { exercises: [{ ...input.exercises[0], exerciseId: 'missing' }] }, /exercise.*not found/i],
    ['missing folder', { folderId: 'missing' }, /folder.*not found/i],
    ['invalid reps', { exercises: [{ ...input.exercises[1], targetSets: [{ reps: MAX_REPS + 1 }] }] }, /reps/i],
    ['invalid duration', { exercises: [{ ...input.exercises[0], targetSets: [{ durationSeconds: MAX_DURATION_SECONDS + 1 }] }] }, /duration/i],
    ['invalid load', { exercises: [{ ...input.exercises[1], targetSets: [{ loadAdjustmentKg: -MAX_LOAD_ADJUSTMENT_KG - 1 }] }] }, /load/i],
    ['invalid per-set rest', { exercises: [{ ...input.exercises[1], targetSets: [{ restSecondsAfter: MAX_REST_SECONDS + 1 }] }] }, /rest/i],
    ['invalid default rest', { exercises: [{ ...input.exercises[0], defaultRestSeconds: -1 }] }, /rest/i],
  ])('rejects %s on create and update without changing the stored template', async (_label, invalidFields, message) => {
    const invalid = { ...input, ...invalidFields }
    await expect(repository.createTemplate(invalid)).rejects.toThrow(message)
    const template = await repository.createTemplate(input)
    await expect(repository.updateTemplate(template.id, invalid)).rejects.toThrow(message)
    expect(await repository.listTemplates()).toEqual([template])
  })

  it('rejects too many exercises on create and update before catalog lookups', async () => {
    const oversized = { ...input, exercises: Array.from({ length: 51 }, (_, index) => ({
      ...input.exercises[0], exerciseId: `exercise-${index}`,
    })) }
    const previous = await repository.createTemplate(input)
    await expect(repository.createTemplate(oversized)).rejects.toThrow(/at most 50 exercises/i)
    await expect(repository.updateTemplate(previous.id, oversized)).rejects.toThrow(/at most 50 exercises/i)
    expect(await repository.getTemplate(previous.id)).toEqual(previous)
  })

  it('rejects too many target sets on create and update', async () => {
    const boundary = { ...input, exercises: [{ ...input.exercises[0], targetSets: Array.from({ length: 50 }, () => ({ durationSeconds: 30 })) }] }
    const previous = await repository.createTemplate(boundary)
    const oversized = { ...input, exercises: [{ ...boundary.exercises[0], targetSets: [...boundary.exercises[0].targetSets, { durationSeconds: 30 }] }] }
    await expect(repository.createTemplate(oversized)).rejects.toThrow(/at most 50 target sets/i)
    await expect(repository.updateTemplate(previous.id, oversized)).rejects.toThrow(/at most 50 target sets/i)
    expect(await repository.getTemplate(previous.id)).toEqual(previous)
  })

  it('rejects archived exercises on create and update', async () => {
    const template = await repository.createTemplate(input)
    await repository.saveExercise({ ...press, archived: true })
    await expect(repository.createTemplate(input)).rejects.toThrow(/archived/i)
    await expect(repository.updateTemplate(template.id, input)).rejects.toThrow(/archived/i)
  })
})

describe('template folders', () => {
  it('creates and renames folders with trimmed names, allowing duplicates', async () => {
    const first = await repository.createTemplateFolder('  Strength   ')
    const second = await repository.createTemplateFolder('Strength')
    const renamed = await repository.renameTemplateFolder(first.id, '  Upper  ')

    expect(first.name).toBe('Strength')
    expect(renamed).toMatchObject({ id: first.id, name: 'Upper', order: first.order, createdAt: first.createdAt })
    expect(first.order).toBeLessThan(second.order)
    expect(await repository.listTemplateFolders()).toEqual([renamed, second])
  })

  it('reindexes imported folders in display order before appending at the order limit', async () => {
    const backup = await repository.exportBackup()
    backup.data.templateFolders = [
      { ...timestamps, id: 'z', name: 'Zed', order: 100_000 },
      { ...timestamps, id: 'a', name: 'Alpha', order: 100_000 },
      { ...timestamps, id: 'b', name: 'Before', order: 9 },
    ]
    await repository.importBackup(backup, 'replace')
    await expect(repository.createTemplateFolder(' ')).rejects.toThrow(/folder name.*required/i)
    expect((await repository.listTemplateFolders()).map(({ order }) => order)).toEqual([9, 100_000, 100_000])

    const added = await repository.createTemplateFolder('New folder')
    expect(added.order).toBe(3)
    expect((await repository.listTemplateFolders()).map(({ name, order }) => [name, order]))
      .toEqual([['Before', 0], ['Alpha', 1], ['Zed', 2], ['New folder', 3]])
  })

  it('sorts equal-order folders by name', async () => {
    const db = await openWorkoutDatabase(databaseName)
    await db.add('templateFolders', { ...timestamps, id: 'a', name: 'Zed', order: 0 })
    await db.add('templateFolders', { ...timestamps, id: 'z', name: 'Alpha', order: 0 })
    expect((await repository.listTemplateFolders()).map(({ name }) => name)).toEqual(['Alpha', 'Zed'])
  })

  it.each([['   ', /folder name.*required/i], ['x'.repeat(61), /60 characters/i]])('rejects invalid folder name %j', async (name, message) => {
    await expect(repository.createTemplateFolder(name)).rejects.toThrow(message)
    const folder = await repository.createTemplateFolder('Cardio')
    await expect(repository.renameTemplateFolder(folder.id, name)).rejects.toThrow(message)
    expect(await repository.listTemplateFolders()).toEqual([folder])
  })

  it('deletes a folder and unfiles all its templates without affecting other folders', async () => {
    const folder = await repository.createTemplateFolder('Lifts')
    const other = await repository.createTemplateFolder('Other')
    const first = await repository.createTemplate({ ...input, folderId: folder.id })
    const second = await repository.createTemplate({ ...input, folderId: folder.id })
    const keep = await repository.createTemplate({ ...input, folderId: other.id })

    await repository.deleteTemplateFolder(folder.id)

    expect(await repository.listTemplateFolders()).toEqual([other])
    expect(await repository.getTemplate(first.id)).not.toHaveProperty('folderId')
    expect(await repository.getTemplate(second.id)).not.toHaveProperty('folderId')
    expect(await repository.getTemplate(keep.id)).toEqual(keep)
  })
})

describe('template summaries', () => {
  async function lastPerformedFor(templateId: string): Promise<string | undefined> {
    const summaries = await repository.listTemplateSummaries()
    const summary = summaries.find(({ template }) => template.id === templateId)
    expect(summary).toBeDefined()
    return summary?.lastPerformedAt
  }

  it('does not share a last-performed date between templates using the same exercises', async () => {
    const used = await repository.createTemplate(input)
    const unused = await repository.createTemplate({ ...input, name: 'Other strength' })
    const workout = await repository.startWorkoutFromTemplate(used.id)
    const entry = (await repository.listWorkoutExercises(workout.id))[0]
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, durationSeconds: 30 })
    const completed = await repository.completeWorkout(workout.id)

    expect(await lastPerformedFor(used.id)).toBe(completed.completedAt)
    expect(await lastPerformedFor(unused.id)).toBeUndefined()
  })

  it('does not count an in-progress session started from the template', async () => {
    const template = await repository.createTemplate(input)
    await repository.startWorkoutFromTemplate(template.id)
    expect(await lastPerformedFor(template.id)).toBeUndefined()
  })

  it('falls back to the next completion, then undefined, when linked sessions are deleted', async () => {
    const { id: templateId } = await repository.createTemplate(input)
    const earlier = { ...timestamps, id: 'earlier', templateId, startedAt: timestamp, completedAt: timestamp }
    const later = { ...earlier, id: 'later', completedAt: '2026-01-02T00:00:00Z' }
    await repository.saveWorkout(earlier)
    await repository.saveWorkout(later)
    expect(await lastPerformedFor(templateId)).toBe(later.completedAt)

    await repository.deleteWorkout(later.id)
    expect(await lastPerformedFor(templateId)).toBe(earlier.completedAt)
    await repository.deleteWorkout(earlier.id)
    expect(await lastPerformedFor(templateId)).toBeUndefined()
  })

  it('duplicates a previously used template without inheriting its last-performed date', async () => {
    const template = await repository.createTemplate(input)
    await repository.saveWorkout({ ...timestamps, id: 'used', templateId: template.id, startedAt: timestamp, completedAt: timestamp })
    const copy = await repository.duplicateTemplate(template.id)
    expect(await lastPerformedFor(template.id)).toBe(timestamp)
    expect(await lastPerformedFor(copy.id)).toBeUndefined()
  })

  it('does not link a source workout when saving it as a new template', async () => {
    const source = await repository.startOrResumeWorkout('Source')
    const entry = await repository.addExerciseToWorkout({ workoutId: source.id, exerciseId: press.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 8 })
    await repository.completeWorkout(source.id)
    const template = await repository.createTemplateFromWorkout(source.id, 'Saved from history')
    expect((await repository.getWorkout(source.id))?.templateId).toBeUndefined()
    expect(await lastPerformedFor(template.id)).toBeUndefined()
  })

  it('preserves last performed when editing a template', async () => {
    const template = await repository.createTemplate(input)
    await repository.saveWorkout({ ...timestamps, id: 'used', templateId: template.id, startedAt: timestamp, completedAt: timestamp })
    const updated = await repository.updateTemplate(template.id, { ...input, name: 'Edited' })
    expect(updated.id).toBe(template.id)
    expect(await lastPerformedFor(updated.id)).toBe(timestamp)
  })

  it('sorts by name and uses the latest completion instant of a linked workout only', async () => {
    const strength = await repository.createTemplate(input)
    const cardio = await repository.createTemplate({ ...input, name: 'Cardio' })
    const completedAt = '2026-01-02T10:00:00-05:00'
    const base = { ...timestamps, startedAt: timestamp, name: strength.name }
    const workouts: Workout[] = [
      { ...base, id: 'first', templateId: strength.id, completedAt },
      { ...base, id: 'second', templateId: strength.id, completedAt: '2026-01-02T14:00:00Z' },
      { ...base, id: 'unlinked', completedAt: '2026-01-03T12:00:00Z' },
      { ...base, id: 'active', templateId: strength.id, startedAt: '2026-01-04T12:00:00Z' },
    ]
    await Promise.all(workouts.map((workout) => repository.saveWorkout(workout)))

    expect(await repository.listTemplateSummaries()).toEqual([
      { template: cardio }, { template: strength, lastPerformedAt: completedAt },
    ])
  })
})
