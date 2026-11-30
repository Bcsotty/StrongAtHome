import { describe, expect, it } from 'vitest'
import type { SetEntry } from './domain/types'
import { MAX_DURATION_SECONDS, MAX_LOAD_ADJUSTMENT_KG, MAX_REPS } from './domain/validation'
import { flipLoadSign, formatPrevious, mergeBests, newBestLabels, parseRowDraft, requiredMissing, sameValues, toRowDraft, valuesOf } from './workoutSetRows'

const LB = 0.45359237

function set(patch: Partial<SetEntry> = {}): SetEntry {
  return { id: 's1', workoutExerciseId: 'we1', order: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...patch }
}

describe('formatPrevious', () => {
  it('returns undefined when there is no set', () => {
    expect(formatPrevious(undefined, 'reps', 'kg')).toBeUndefined()
  })

  it('formats each measurement mode', () => {
    expect(formatPrevious(set({ reps: 9, loadAdjustmentKg: 15 * LB }), 'reps-load', 'lb')).toBe('+15 lb × 9')
    expect(formatPrevious(set({ reps: 9 }), 'reps-load', 'lb')).toBe('9 reps')
    expect(formatPrevious(set({ reps: 9 }), 'reps', 'kg')).toBe('9 reps')
    expect(formatPrevious(set({ durationSeconds: 90 }), 'time', 'kg')).toBe('1:30')
    expect(formatPrevious(set({ durationSeconds: 90, loadAdjustmentKg: -5 }), 'time-load', 'kg')).toBe('−5 kg × 1:30')
    expect(formatPrevious(set({ durationSeconds: 90 }), 'time-load', 'kg')).toBe('1:30')
  })

  it('returns undefined when the main value is missing', () => {
    expect(formatPrevious(set({ loadAdjustmentKg: 5 }), 'reps-load', 'kg')).toBeUndefined()
    expect(formatPrevious(set({}), 'time', 'kg')).toBeUndefined()
  })
})

describe('toRowDraft', () => {
  it('turns stored values into input text', () => {
    expect(toRowDraft(set({ reps: 8, durationSeconds: 75, loadAdjustmentKg: 20 * LB }), 'lb')).toEqual({ reps: '8', durationSeconds: '1:15', load: '20' })
  })

  it('uses empty text for missing values', () => {
    expect(toRowDraft(set(), 'kg')).toEqual({ reps: '', durationSeconds: '', load: '' })
  })
})

describe('parseRowDraft', () => {
  const blank = { reps: '', durationSeconds: '', load: '' }

  it('turns blank fields into undefined for the mode fields only', () => {
    const parsed = parseRowDraft(blank, set(), 'reps-load', 'kg')
    expect(parsed).toEqual({ ok: true, values: { reps: undefined, loadAdjustmentKg: undefined } })
    expect(parsed.ok && 'durationSeconds' in parsed.values).toBe(false)
  })

  it('parses reps, m:ss or seconds, and load', () => {
    expect(parseRowDraft({ reps: ' 12 ', durationSeconds: '', load: '-2.5' }, set(), 'reps-load', 'kg'))
      .toEqual({ ok: true, values: { reps: 12, loadAdjustmentKg: -2.5 } })
    expect(parseRowDraft({ ...blank, durationSeconds: '1:30' }, set(), 'time', 'kg')).toEqual({ ok: true, values: { durationSeconds: 90 } })
    expect(parseRowDraft({ ...blank, durationSeconds: '45' }, set(), 'time', 'kg')).toEqual({ ok: true, values: { durationSeconds: 45 } })
  })

  it.each(['0', '1.5', '-3', 'abc', String(MAX_REPS + 1)])('rejects reps %s', (reps) => {
    expect(parseRowDraft({ ...blank, reps }, set(), 'reps', 'kg')).toEqual({ ok: false, error: `Enter reps from 1 to ${MAX_REPS}.` })
  })

  it.each(['0', '0:00', 'abc', '1:75', String(MAX_DURATION_SECONDS + 1)])('rejects time %s', (durationSeconds) => {
    const parsed = parseRowDraft({ ...blank, durationSeconds }, set(), 'time', 'kg')
    expect(parsed).toEqual({ ok: false, error: 'Enter a time from 0:01 to 24:00:00.' })
  })

  it('rejects non-numeric and out-of-range load', () => {
    expect(parseRowDraft({ ...blank, reps: '5', load: 'heavy' }, set(), 'reps-load', 'kg')).toEqual({ ok: false, error: 'Enter a valid load.' })
    const tooHeavy = parseRowDraft({ ...blank, reps: '5', load: String(MAX_LOAD_ADJUSTMENT_KG + 1) }, set(), 'reps-load', 'kg')
    expect(tooHeavy.ok).toBe(false)
    expect(parseRowDraft({ ...blank, reps: '5', load: String(-MAX_LOAD_ADJUSTMENT_KG - 1) }, set(), 'reps-load', 'kg').ok).toBe(false)
    expect(parseRowDraft({ ...blank, reps: '5', load: String(MAX_LOAD_ADJUSTMENT_KG) }, set(), 'reps-load', 'kg').ok).toBe(true)
  })

  it('converts lb input to kilograms but keeps unchanged text exact', () => {
    const parsed = parseRowDraft({ ...blank, reps: '5', load: '10' }, set(), 'reps-load', 'lb')
    expect(parsed.ok && parsed.values.loadAdjustmentKg).toBeCloseTo(10 * LB, 10)
    const stored = set({ reps: 5, loadAdjustmentKg: 4.5 })
    expect(parseRowDraft(toRowDraft(stored, 'lb'), stored, 'reps-load', 'lb')).toEqual({ ok: true, values: { reps: 5, loadAdjustmentKg: 4.5 } })
  })
})

describe('requiredMissing', () => {
  it('asks for the missing required field', () => {
    expect(requiredMissing({}, 'reps')).toBe('Enter reps to complete this set.')
    expect(requiredMissing({ reps: 5 }, 'reps-load')).toBeUndefined()
    expect(requiredMissing({}, 'time-load')).toBe('Enter a time to complete this set.')
    expect(requiredMissing({ durationSeconds: 30 }, 'time')).toBeUndefined()
  })
})

describe('flipLoadSign', () => {
  it.each([['', ''], ['15', '-15'], ['-15', '15'], ['+15', '-15'], ['−15', '15'], ['2.5', '-2.5'], ['0', '0']])('%j -> %j', (input, expected) => {
    expect(flipLoadSign(input)).toBe(expected)
  })
})

describe('valuesOf', () => {
  it('keeps only the fields the mode uses', () => {
    const stored = set({ reps: 5, durationSeconds: 30, loadAdjustmentKg: 2 })
    expect(valuesOf(stored, 'reps')).toEqual({ reps: 5 })
    expect(valuesOf(stored, 'time-load')).toEqual({ durationSeconds: 30, loadAdjustmentKg: 2 })
  })
})

describe('personal bests', () => {
  it('labels the bests a set beats', () => {
    const bests = { maxReps: 10, longestDurationSeconds: 60, greatestLoadAdjustmentKg: 5 }
    expect(newBestLabels(set({ reps: 11, durationSeconds: 61, loadAdjustmentKg: 6 }), bests)).toEqual(['Most reps', 'Longest time', 'Highest load adjustment'])
    expect(newBestLabels(set({ reps: 10, durationSeconds: 60, loadAdjustmentKg: 5 }), bests)).toEqual([])
    expect(newBestLabels(set({ reps: 1 }))).toEqual(['Most reps'])
  })

  it('merges a set into the bests', () => {
    const merged = mergeBests({ maxReps: 10, completedSetCount: 3 }, set({ reps: 12, loadAdjustmentKg: -5 }))
    expect(merged).toMatchObject({ maxReps: 12, completedSetCount: 3, greatestLoadAdjustmentKg: -5 })
    expect(merged.longestDurationSeconds).toBeUndefined()
  })
})

describe('sameValues', () => {
  it('compares only the values the measurement mode records', () => {
    const a = set({ reps: 5, durationSeconds: 30, loadAdjustmentKg: 20 })
    expect(sameValues(a, set({ reps: 5, durationSeconds: 99, loadAdjustmentKg: 20 }), 'reps-load')).toBe(true)
    expect(sameValues(a, set({ reps: 6, durationSeconds: 30, loadAdjustmentKg: 20 }), 'reps-load')).toBe(false)
    expect(sameValues(a, set({ reps: 5, durationSeconds: 30, loadAdjustmentKg: 22.5 }), 'reps-load')).toBe(false)
    expect(sameValues(a, set({ reps: 9, durationSeconds: 31 }), 'time')).toBe(false)
  })
})
