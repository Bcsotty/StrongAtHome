import { describe, expect, it } from 'vitest'
import type { WorkoutTemplate } from './domain/types'
import { measurementModeLabel, templateExerciseSummary } from './templateFormat'

const template = (names: string[]): WorkoutTemplate => ({
  id: 't1',
  name: 'Push',
  exercises: names.map((name, order) => ({
    id: `e${order}`, exerciseId: `x${order}`, order, exerciseNameSnapshot: name,
    measurementModeSnapshot: 'reps', targetSets: [{ reps: 8 }],
  })),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

describe('templateExerciseSummary', () => {
  it('joins the exercise name snapshots in order', () => {
    expect(templateExerciseSummary(template(['Bench press', 'Plank']))).toBe('Bench press, Plank')
  })

  it('is empty for a template with no exercises', () => {
    expect(templateExerciseSummary(template([]))).toBe('')
  })
})

describe('measurementModeLabel', () => {
  it('describes every measurement mode', () => {
    expect(measurementModeLabel('reps')).toBe('Reps')
    expect(measurementModeLabel('time')).toBe('Time')
    expect(measurementModeLabel('reps-load')).toBe('Reps + load')
    expect(measurementModeLabel('time-load')).toBe('Time + load')
  })
})
