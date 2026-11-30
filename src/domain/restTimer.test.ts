import { describe, expect, it, vi } from 'vitest'
import { computeActiveRest, spentDeadlineSetIds } from './restTimer'
import type { SetEntry, WorkoutExercise } from './types'

const T0 = Date.parse('2026-11-29T12:00:00.000Z')
const iso = (offsetSeconds: number) => new Date(T0 + offsetSeconds * 1000).toISOString()

const entry = (id: string, defaultRestSeconds?: number): WorkoutExercise => ({
  id, workoutId: 'w', exerciseId: `ex-${id}`, order: 0, exerciseNameSnapshot: `Exercise ${id}`, measurementModeSnapshot: 'reps', defaultRestSeconds,
})
const set = (id: string, workoutExerciseId: string, extra: Partial<SetEntry> = {}): SetEntry => ({
  id, workoutExerciseId, order: 0, reps: 5, completedAt: iso(0), createdAt: iso(-1000), updatedAt: iso(0), ...extra,
})
const noOverride = () => undefined

describe('computeActiveRest', () => {
  it('starts the rest when a set is completed, using the set rest and the completion time', () => {
    const rest = computeActiveRest({
      entries: [entry('a', 60)], sets: [set('s1', 'a', { restSecondsAfter: 90 })], now: T0 + 10_000, storedDeadline: noOverride,
    })
    expect(rest).toEqual({ setId: 's1', workoutExerciseId: 'a', label: 'Exercise a', endsAt: T0 + 90_000, totalSeconds: 90 })
  })

  it('uses the exercise default rest when the set has none', () => {
    const rest = computeActiveRest({ entries: [entry('a', 45)], sets: [set('s1', 'a')], now: T0, storedDeadline: noOverride })
    expect(rest?.endsAt).toBe(T0 + 45_000)
  })

  it('treats a rest of 0 as no rest, even when the exercise default is set', () => {
    const input = { entries: [entry('a', 90)], now: T0, storedDeadline: noOverride }
    expect(computeActiveRest({ ...input, sets: [set('s1', 'a', { restSecondsAfter: 0 })] })).toBeUndefined()
    expect(computeActiveRest({ ...input, sets: [set('s1', 'a', { restSecondsAfter: 0 })], storedDeadline: () => T0 + 60_000 })).toBeUndefined()
  })

  it('returns undefined with no completed sets, no rest configured, or an elapsed rest', () => {
    expect(computeActiveRest({ entries: [entry('a', 60)], sets: [], now: T0, storedDeadline: noOverride })).toBeUndefined()
    expect(computeActiveRest({ entries: [entry('a')], sets: [set('s1', 'a')], now: T0, storedDeadline: noOverride })).toBeUndefined()
    expect(computeActiveRest({ entries: [entry('a', 60)], sets: [set('s1', 'a')], now: T0 + 60_000, storedDeadline: noOverride })).toBeUndefined()
    expect(computeActiveRest({ entries: [entry('a', 60)], sets: [set('s1', 'a')], now: T0 + 59_999, storedDeadline: noOverride })?.endsAt).toBe(T0 + 60_000)
  })

  it('belongs to the most recently completed set across exercises, not the latest created one', () => {
    const rest = computeActiveRest({
      entries: [entry('a', 60), entry('b', 120)],
      sets: [
        set('older', 'a', { completedAt: iso(0), createdAt: iso(100) }),
        set('newer', 'b', { completedAt: iso(30), createdAt: iso(-50) }),
      ],
      now: T0 + 40_000,
      storedDeadline: noOverride,
    })
    expect(rest).toMatchObject({ setId: 'newer', workoutExerciseId: 'b', label: 'Exercise b', endsAt: T0 + 150_000, totalSeconds: 120 })
  })

  it('ignores planned sets that have not been checked done', () => {
    const rest = computeActiveRest({
      entries: [entry('a', 60)],
      sets: [set('done', 'a', { completedAt: iso(0) }), set('planned', 'a', { completedAt: undefined, createdAt: iso(20), order: 1 })],
      now: T0 + 25_000,
      storedDeadline: noOverride,
    })
    expect(rest?.setId).toBe('done')
  })

  it('ignores sets that belong to other workouts and unparseable timestamps', () => {
    const rest = computeActiveRest({
      entries: [entry('a', 60)],
      sets: [set('foreign', 'zzz', { completedAt: iso(50) }), set('broken', 'a', { completedAt: 'nope' }), set('ok', 'a')],
      now: T0,
      storedDeadline: noOverride,
    })
    expect(rest?.setId).toBe('ok')
  })

  it('ignores a set completed more than 60 s in the future, but tolerates small clock skew', () => {
    const base = { entries: [entry('a', 60)], now: T0, storedDeadline: noOverride }
    expect(computeActiveRest({ ...base, sets: [set('future', 'a', { completedAt: iso(61) })] })).toBeUndefined()
    expect(computeActiveRest({ ...base, sets: [set('skewed', 'a', { completedAt: iso(60) })] })?.setId).toBe('skewed')
    // A far-future set must not hide the genuine latest completion.
    const rest = computeActiveRest({ ...base, sets: [set('future', 'a', { completedAt: iso(86_400) }), set('real', 'a', { completedAt: iso(-10) })] })
    expect(rest?.setId).toBe('real')
  })

  it('indexes the entries by id instead of scanning them for every set', () => {
    const entries = Array.from({ length: 50 }, (_, index) => entry(`e${index}`, 60))
    const scan = vi.spyOn(entries, 'find')
    const sets = entries.flatMap((candidate, index) => [set(`s${index}`, candidate.id, { completedAt: iso(index) })])
    const rest = computeActiveRest({ entries, sets, now: T0 + 50_000, storedDeadline: noOverride })
    expect(rest?.setId).toBe('s49')
    expect(scan).not.toHaveBeenCalled()
  })

  it('prefers a stored deadline override and reports the extended total', () => {
    const lookups: string[] = []
    const rest = computeActiveRest({
      entries: [entry('a', 60)], sets: [set('s1', 'a')], now: T0 + 5_000,
      storedDeadline: (id) => { lookups.push(id); return T0 + 75_000 },
    })
    expect(lookups).toEqual(['s1'])
    expect(rest).toMatchObject({ endsAt: T0 + 75_000, totalSeconds: 75 })
  })

  it('ignores an override written before the set was (re-)completed, so re-checking a skipped set rests again', () => {
    const rest = computeActiveRest({
      entries: [entry('a', 60)], sets: [set('s1', 'a', { completedAt: iso(100) })], now: T0 + 105_000, storedDeadline: () => T0 + 50_000,
    })
    expect(rest).toMatchObject({ endsAt: T0 + 160_000, totalSeconds: 60 })
  })

  it('returns undefined once an override has been skipped to the past, and ignores invalid overrides', () => {
    const base = { entries: [entry('a', 60)], sets: [set('s1', 'a')], now: T0 + 5_000 }
    expect(computeActiveRest({ ...base, storedDeadline: () => T0 + 4_000 })).toBeUndefined()
    expect(computeActiveRest({ ...base, storedDeadline: () => Number.NaN })?.endsAt).toBe(T0 + 60_000)
    expect(computeActiveRest({ ...base, storedDeadline: () => 0 })?.endsAt).toBe(T0 + 60_000)
  })
})

describe('spentDeadlineSetIds', () => {
  const entries = [entry('a', 60)]
  const spent = (sets: SetEntry[], now: number, deadlines: Record<string, number>) =>
    spentDeadlineSetIds({ entries, sets, now, storedDeadline: (id) => deadlines[id] })

  it('keeps a deadline while it or the natural rest is still ahead', () => {
    const sets = [set('s1', 'a')]
    expect(spent(sets, T0 + 30_000, { s1: T0 + 10_000 })).toEqual([])
    expect(spent(sets, T0 + 70_000, { s1: T0 + 90_000 })).toEqual([])
  })

  it('reports a deadline once both it and the natural rest end have passed', () => {
    const sets = [set('s1', 'a')]
    expect(spent(sets, T0 + 60_000, { s1: T0 + 10_000 })).toEqual(['s1'])
    expect(spent(sets, T0 + 90_000, { s1: T0 + 90_000 })).toEqual(['s1'])
  })

  it('reports a deadline of a set that is no longer completed, and ignores sets without one', () => {
    const sets = [set('s1', 'a', { completedAt: undefined }), set('s2', 'a')]
    expect(spent(sets, T0, { s1: T0 + 10_000 })).toEqual(['s1'])
  })
})
