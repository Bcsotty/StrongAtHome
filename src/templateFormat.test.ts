import { describe, expect, it } from 'vitest'
import type { TemplateFolder, TemplateSummary, WorkoutTemplate } from './domain/types'
import { groupTemplates, templateExerciseSummary } from './templateFormat'

const stamp = '2026-01-01T00:00:00.000Z'

const template = (id: string, names: string[], folderId?: string): WorkoutTemplate => ({
  id,
  name: id,
  ...(folderId && { folderId }),
  exercises: names.map((name, order) => ({
    id: `${id}-e${order}`, exerciseId: `x${order}`, order, exerciseNameSnapshot: name,
    measurementModeSnapshot: 'reps', targetSets: [{ reps: 8 }],
  })),
  createdAt: stamp,
  updatedAt: stamp,
})

const folder = (id: string, order: number): TemplateFolder => ({ id, name: id, order, createdAt: stamp, updatedAt: stamp })
const summary = (value: WorkoutTemplate): TemplateSummary => ({ template: value })

describe('templateExerciseSummary', () => {
  it('joins the exercise name snapshots in order', () => {
    expect(templateExerciseSummary(template('t', ['Bench press', 'Plank']))).toBe('Bench press, Plank')
  })

  it('is empty for a template with no exercises', () => {
    expect(templateExerciseSummary(template('t', []))).toBe('')
  })
})

describe('groupTemplates', () => {
  it('puts templates in their folder and the rest in unfiled, keeping folder and template order', () => {
    const groups = groupTemplates(
      [summary(template('a', [], 'f2')), summary(template('b', [])), summary(template('c', [], 'f1')), summary(template('d', [], 'f2'))],
      [folder('f1', 0), folder('f2', 1), folder('empty', 2)],
    )

    expect(groups.folders.map(({ folder: { id }, items }) => [id, items.map((item) => item.template.id)])).toEqual([
      ['f1', ['c']], ['f2', ['a', 'd']], ['empty', []],
    ])
    expect(groups.unfiled.map((item) => item.template.id)).toEqual(['b'])
  })

  it('treats a template whose folder no longer exists as unfiled', () => {
    const groups = groupTemplates([summary(template('a', [], 'gone'))], [])

    expect(groups.unfiled.map((item) => item.template.id)).toEqual(['a'])
  })
})
