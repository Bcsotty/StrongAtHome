import { describe, expect, it } from 'vitest'
import { formatLoad, fromKilograms, toKilograms } from './units'
import { validateExercise, validateSetEntry } from './validation'
import type { SetEntryDraft } from './types'

const draft = (values: Partial<SetEntryDraft> = {}): SetEntryDraft => ({
  workoutExerciseId: 'workout-exercise-1',
  order: 0,
  reps: 8,
  ...values,
})

describe('set validation', () => {
  it('requires reps for repetition measurements', () => {
    expect(validateSetEntry(draft({ reps: undefined }), 'reps')).toContain('Enter a whole-number rep count greater than zero.')
  })

  it('requires positive whole seconds for timed measurements', () => {
    expect(validateSetEntry(draft({ reps: undefined, durationSeconds: 30 }), 'time')).toEqual([])
    expect(validateSetEntry(draft({ reps: undefined, durationSeconds: 0 }), 'time')).toContain('Enter a duration in whole seconds greater than zero.')
  })

  it('allows negative, zero, and positive signed load values', () => {
    for (const loadAdjustmentKg of [-12.5, 0, 10]) {
      expect(validateSetEntry(draft({ loadAdjustmentKg }), 'reps-load')).toEqual([])
    }
  })

  it('accepts per-set rest overrides in whole seconds and rejects invalid values', () => {
    expect(validateSetEntry(draft({ restSecondsAfter: 0 }), 'reps')).toEqual([])
    expect(validateSetEntry(draft({ restSecondsAfter: 150 }), 'reps')).toEqual([])
    expect(validateSetEntry(draft({ restSecondsAfter: -1 }), 'reps')).toContain('Rest override must be a non-negative whole number of seconds.')
    expect(validateSetEntry(draft({ restSecondsAfter: 1.5 }), 'reps')).toContain('Rest override must be a non-negative whole number of seconds.')
  })

  it.each([
    ['reps', 'reps-load', 10_000, /rep count/i],
    ['durationSeconds', 'time-load', 86_400, /duration/i],
    ['restSecondsAfter', 'reps-load', 86_400, /rest override/i],
    ['order', 'reps-load', 100_000, /order/i],
  ] as const)('bounds %s to safe integers', (field, mode, max, message) => {
    const base = mode === 'time-load' ? { reps: undefined } : {}
    expect(validateSetEntry(draft({ ...base, [field]: max }), mode)).toEqual([])
    for (const value of [max + 1, Number.MAX_SAFE_INTEGER + 1]) {
      expect(validateSetEntry(draft({ ...base, [field]: value }), mode)).toEqual([expect.stringMatching(message)])
    }
  })

  it('bounds signed load adjustments in either direction', () => {
    for (const loadAdjustmentKg of [-2_000, 2_000]) {
      expect(validateSetEntry(draft({ loadAdjustmentKg }), 'reps-load')).toEqual([])
    }
    for (const loadAdjustmentKg of [-2_001, 2_001, Infinity, NaN]) {
      expect(validateSetEntry(draft({ loadAdjustmentKg }), 'reps-load')).toEqual([expect.stringMatching(/load adjustment/i)])
    }
  })

  it('rejects fields that do not match the exercise measurement mode', () => {
    expect(validateSetEntry(draft({ durationSeconds: 30 }), 'reps')).toContain('This exercise does not use duration.')
    expect(validateSetEntry(draft({ loadAdjustmentKg: 4 }), 'reps')).toContain('This exercise does not use a load adjustment.')
  })
})

describe('exercise equipment validation', () => {
  const baseExercise = {
    id: 'exercise-1',
    name: 'Goblet squat',
    measurementMode: 'reps-load' as const,
    archived: false,
    createdAt: '2026-10-26T12:00:00.000Z',
    updatedAt: '2026-10-26T12:00:00.000Z',
  }

  it('accepts the supported equipment labels', () => {
    for (const equipment of ['Dumbell', 'Barbell', 'Bodyweight'] as const) {
      expect(validateExercise({ ...baseExercise, equipment })).toEqual([])
    }
  })

  it('rejects unlisted equipment values', () => {
    expect(validateExercise({ ...baseExercise, equipment: 'Resistance band' as never })).toContain(
      'Choose Dumbell, Barbell, or Bodyweight equipment.',
    )
  })
})

describe('load unit conversion', () => {
  it('converts between pounds and normalized kilograms', () => {
    expect(toKilograms(10, 'lb')).toBeCloseTo(4.5359237)
    expect(fromKilograms(4.5359237, 'lb')).toBeCloseTo(10)
  })

  it('keeps assistance signed and distinguishes zero from no recorded load', () => {
    expect(formatLoad(toKilograms(-20, 'lb'), 'lb')).toBe('−20 lb')
    expect(formatLoad(0, 'kg')).toBe('0 kg')
    expect(formatLoad(undefined, 'kg')).toBe('—')
  })
})
