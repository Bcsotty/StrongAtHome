import { describe, expect, it } from 'vitest'
import type { Exercise, WorkoutTemplate } from './domain/types'
import {
  buildTemplateInput, draftFromTemplate, emptyDraft, templateDraftReducer, type TemplateDraft,
} from './templateDraft'

const bench = { id: 'bench', name: 'Bench press', measurementMode: 'reps-load' as const }
const plank = { id: 'plank', name: 'Plank', measurementMode: 'time' as const }
const squat = { id: 'squat', name: 'Squat', measurementMode: 'reps' as const }
const hold = { id: 'hold', name: 'Weighted hold', measurementMode: 'time-load' as const }

const withExercises = (...exercises: Array<Pick<Exercise, 'id' | 'name' | 'measurementMode'>>): TemplateDraft =>
  templateDraftReducer(emptyDraft(), { type: 'addExercises', exercises })

describe('templateDraftReducer', () => {
  it('replaces the whole draft when a stored template is loaded', () => {
    const loaded = withExercises(plank)
    expect(templateDraftReducer(withExercises(bench), { type: 'load', draft: loaded })).toBe(loaded)
  })

  it('adds exercises in order, each with one blank set', () => {
    const draft = withExercises(bench, plank)
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['bench', 'plank'])
    expect(draft.exercises[0].sets).toHaveLength(1)
    expect(draft.exercises[0].sets[0]).toMatchObject({ reps: '', durationSeconds: '', load: '' })
  })

  it('ignores an exercise that is already in the draft', () => {
    const draft = templateDraftReducer(withExercises(bench), { type: 'addExercises', exercises: [bench, plank] })
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['bench', 'plank'])
  })

  it('adds a set that copies the previous set and removes sets but never the last one', () => {
    let draft = withExercises(squat)
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'squat', index: 0, field: 'reps', value: '8' })
    draft = templateDraftReducer(draft, { type: 'addSet', key: 'squat' })
    expect(draft.exercises[0].sets.map((set) => set.reps)).toEqual(['8', '8'])

    draft = templateDraftReducer(draft, { type: 'removeSet', key: 'squat', index: 0 })
    expect(draft.exercises[0].sets).toHaveLength(1)
    draft = templateDraftReducer(draft, { type: 'removeSet', key: 'squat', index: 0 })
    expect(draft.exercises[0].sets).toHaveLength(1)
  })

  it('moves exercises up and down and ignores moves past either end', () => {
    let draft = withExercises(bench, plank, squat)
    draft = templateDraftReducer(draft, { type: 'moveExercise', key: 'squat', direction: -1 })
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['bench', 'squat', 'plank'])
    draft = templateDraftReducer(draft, { type: 'moveExercise', key: 'bench', direction: -1 })
    draft = templateDraftReducer(draft, { type: 'moveExercise', key: 'plank', direction: 1 })
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['bench', 'squat', 'plank'])
  })

  it('removes an exercise', () => {
    const draft = templateDraftReducer(withExercises(bench, plank), { type: 'removeExercise', key: 'bench' })
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['plank'])
  })
})

describe('buildTemplateInput', () => {
  const valid = (): TemplateDraft => {
    let draft = withExercises(bench, plank)
    draft = templateDraftReducer(draft, { type: 'name', value: '  Push day  ' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'reps', value: '8' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'plank', index: 0, field: 'durationSeconds', value: '45' })
    return draft
  }

  it('builds a trimmed input with only the fields each measurement mode uses', () => {
    let draft = valid()
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'load', value: '-10' })
    draft = templateDraftReducer(draft, { type: 'rest', key: 'bench', value: '120' })
    draft = templateDraftReducer(draft, { type: 'folder', value: 'folder-1' })

    expect(buildTemplateInput(draft, 'kg')).toEqual({
      ok: true,
      input: {
        name: 'Push day',
        folderId: 'folder-1',
        exercises: [
          { exerciseId: 'bench', targetSets: [{ reps: 8, loadAdjustmentKg: -10 }], defaultRestSeconds: 120 },
          { exerciseId: 'plank', targetSets: [{ durationSeconds: 45 }] },
        ],
      },
    })
  })

  it('converts a pound load to kilograms', () => {
    const draft = templateDraftReducer(valid(), { type: 'updateSet', key: 'bench', index: 0, field: 'load', value: '100' })
    const result = buildTemplateInput(draft, 'lb')
    expect(result.ok && result.input.exercises[0].targetSets[0].loadAdjustmentKg).toBeCloseTo(45.359237, 5)
  })

  it('leaves the folder out when none is chosen', () => {
    const result = buildTemplateInput(valid(), 'kg')
    expect(result.ok && 'folderId' in result.input).toBe(false)
  })

  it('reports a missing name, a name over 80 characters and an empty template', () => {
    const noName = buildTemplateInput(templateDraftReducer(valid(), { type: 'name', value: '   ' }), 'kg')
    expect(noName).toEqual({ ok: false, errors: ['Enter a template name.'] })

    const long = buildTemplateInput(templateDraftReducer(valid(), { type: 'name', value: 'x'.repeat(81) }), 'kg')
    expect(long).toEqual({ ok: false, errors: ['Template name must be at most 80 characters.'] })

    const empty = buildTemplateInput(templateDraftReducer(emptyDraft(), { type: 'name', value: 'Empty' }), 'kg')
    expect(empty).toEqual({ ok: false, errors: ['Add at least one exercise.'] })
  })

  it('names the exercise and set for every invalid target', () => {
    let draft = withExercises(bench, plank, hold)
    draft = templateDraftReducer(draft, { type: 'name', value: 'Mixed' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'reps', value: '0' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'plank', index: 0, field: 'durationSeconds', value: '1.5' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'hold', index: 0, field: 'durationSeconds', value: '30' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'hold', index: 0, field: 'load', value: 'abc' })
    draft = templateDraftReducer(draft, { type: 'rest', key: 'hold', value: '-5' })

    const result = buildTemplateInput(draft, 'kg')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors).toEqual([
      'Bench press, set 1: enter reps from 1 to 10000.',
      'Plank, set 1: enter whole seconds from 1 to 86400.',
      'Weighted hold, set 1: enter a valid load.',
      'Weighted hold: rest must be a whole number of seconds from 0 to 86400.',
    ])
  })

  it('saves a set with every field blank as an empty target that still counts as a planned set', () => {
    let draft = withExercises(bench, plank)
    draft = templateDraftReducer(draft, { type: 'name', value: 'Blank' })
    draft = templateDraftReducer(draft, { type: 'addSet', key: 'bench' })

    expect(buildTemplateInput(draft, 'kg')).toEqual({
      ok: true,
      input: { name: 'Blank', exercises: [{ exerciseId: 'bench', targetSets: [{}, {}] }, { exerciseId: 'plank', targetSets: [{}] }] },
    })
  })

  it('treats whitespace-only fields as blank and keeps the entered ones', () => {
    let draft = withExercises(bench)
    draft = templateDraftReducer(draft, { type: 'name', value: 'Partial' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'reps', value: '  ' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'load', value: '15' })

    const result = buildTemplateInput(draft, 'kg')
    expect(result.ok && result.input.exercises[0].targetSets).toEqual([{ loadAdjustmentKg: 15 }])
  })

  it('still validates entered reps and duration when other fields are blank', () => {
    let draft = withExercises(bench, plank)
    draft = templateDraftReducer(draft, { type: 'name', value: 'Bad' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'bench', index: 0, field: 'reps', value: '10001' })
    draft = templateDraftReducer(draft, { type: 'updateSet', key: 'plank', index: 0, field: 'durationSeconds', value: '-3' })

    const result = buildTemplateInput(draft, 'kg')
    expect(!result.ok && result.errors).toEqual([
      'Bench press, set 1: enter reps from 1 to 10000.',
      'Plank, set 1: enter whole seconds from 1 to 86400.',
    ])
  })

  it('rejects a load beyond the supported range', () => {
    const draft = templateDraftReducer(valid(), { type: 'updateSet', key: 'bench', index: 0, field: 'load', value: '2001' })
    const result = buildTemplateInput(draft, 'kg')
    expect(!result.ok && result.errors).toEqual(['Bench press, set 1: load must be between -2000 and 2000 kg.'])
  })
})

describe('draftFromTemplate', () => {
  const template: WorkoutTemplate = {
    id: 't1',
    name: 'Legs',
    folderId: 'f1',
    exercises: [{
      id: 'te1', exerciseId: 'bench', order: 0, exerciseNameSnapshot: 'Bench press', measurementModeSnapshot: 'reps-load',
      defaultRestSeconds: 90,
      targetSets: [{ reps: 5, loadAdjustmentKg: 45.359237, restSecondsAfter: 60 }, { reps: 5, loadAdjustmentKg: -10 }],
    }],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }

  it('loads the stored template with loads shown in the user unit', () => {
    const draft = draftFromTemplate(template, 'lb')
    expect(draft).toMatchObject({ name: 'Legs', folderId: 'f1' })
    expect(draft.exercises[0]).toMatchObject({ exerciseId: 'bench', name: 'Bench press', mode: 'reps-load', restSeconds: '90' })
    expect(draft.exercises[0].sets.map((set) => [set.reps, set.load])).toEqual([['5', '100'], ['5', '-22.05']])
  })

  it('round-trips an untouched template without drifting loads or dropping per-set rest', () => {
    const result = buildTemplateInput(draftFromTemplate(template, 'lb'), 'lb')
    expect(result).toEqual({
      ok: true,
      input: {
        name: 'Legs',
        folderId: 'f1',
        exercises: [{
          exerciseId: 'bench',
          defaultRestSeconds: 90,
          targetSets: [{ reps: 5, loadAdjustmentKg: 45.359237, restSecondsAfter: 60 }, { reps: 5, loadAdjustmentKg: -10 }],
        }],
      },
    })
  })
})
