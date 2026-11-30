import { afterEach, describe, expect, it, vi } from 'vitest'
import { restTimerStorageKey, stopwatchStorageKey } from './domain/timers'
import {
  clearRestDeadline, pruneRestDeadlines, readRestDeadline, readStopwatch, writeRestDeadline, writeStopwatch,
} from './workoutTimerStorage'

const NOW = 1_800_000_000_000
const SECOND = 1000
const HOUR = 3_600_000

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const putStopwatch = (value: string) => localStorage.setItem(stopwatchStorageKey('e1'), value)
const putDeadline = (setId: string, value: string) => localStorage.setItem(restTimerStorageKey(setId), value)

describe('readStopwatch', () => {
  it('returns a recent start time, and nothing when none is stored', () => {
    expect(readStopwatch('e1', NOW)).toBeUndefined()
    putStopwatch(String(NOW - 5 * SECOND))
    expect(readStopwatch('e1', NOW)).toBe(NOW - 5 * SECOND)
  })

  it('rejects values that are not positive safe integers', () => {
    for (const bad of ['abc', '', '0', '-5', '1.5', '9007199254740993', 'Infinity', 'NaN']) {
      putStopwatch(bad)
      expect(readStopwatch('e1', NOW), bad).toBeUndefined()
    }
  })

  it('tolerates up to 60 s of clock skew into the future and rejects more', () => {
    putStopwatch(String(NOW + 60 * SECOND))
    expect(readStopwatch('e1', NOW)).toBe(NOW + 60 * SECOND)
    putStopwatch(String(NOW + 60 * SECOND + 1))
    expect(readStopwatch('e1', NOW)).toBeUndefined()
  })

  it('rejects a start older than 24 hours', () => {
    putStopwatch(String(NOW - 24 * HOUR))
    expect(readStopwatch('e1', NOW)).toBe(NOW - 24 * HOUR)
    putStopwatch(String(NOW - 24 * HOUR - 1))
    expect(readStopwatch('e1', NOW)).toBeUndefined()
  })

  it('returns nothing when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(readStopwatch('e1', NOW)).toBeUndefined()
  })
})

describe('readRestDeadline', () => {
  it('returns a plausible deadline, including one that has already passed', () => {
    expect(readRestDeadline('s1', NOW)).toBeUndefined()
    putDeadline('s1', String(NOW + 90 * SECOND))
    expect(readRestDeadline('s1', NOW)).toBe(NOW + 90 * SECOND)
    putDeadline('s1', String(NOW - 10 * SECOND))
    expect(readRestDeadline('s1', NOW)).toBe(NOW - 10 * SECOND)
  })

  it('rejects values that are not positive safe integers', () => {
    for (const bad of ['abc', '', '0', '-5', '2.5', '9007199254740993', 'Infinity']) {
      putDeadline('s1', bad)
      expect(readRestDeadline('s1', NOW), bad).toBeUndefined()
    }
  })

  it('rejects a deadline more than two hours ahead', () => {
    putDeadline('s1', String(NOW + 2 * HOUR))
    expect(readRestDeadline('s1', NOW)).toBe(NOW + 2 * HOUR)
    putDeadline('s1', String(NOW + 2 * HOUR + 1))
    expect(readRestDeadline('s1', NOW)).toBeUndefined()
  })
})

describe('writing and clearing', () => {
  it('round-trips a stopwatch start and a rest deadline', () => {
    const now = Date.now()
    writeStopwatch('e1', now - SECOND)
    writeRestDeadline('s1', now + 30 * SECOND)
    expect(readStopwatch('e1')).toBe(now - SECOND)
    expect(readRestDeadline('s1')).toBe(now + 30 * SECOND)
  })

  it('clearRestDeadline removes only that set\'s key', () => {
    putDeadline('s1', String(NOW))
    putDeadline('s2', String(NOW))
    clearRestDeadline('s1')
    expect(localStorage.getItem(restTimerStorageKey('s1'))).toBeNull()
    expect(localStorage.getItem(restTimerStorageKey('s2'))).not.toBeNull()
  })

  it('clearRestDeadline and writeRestDeadline ignore storage failures', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    expect(() => clearRestDeadline('s1')).not.toThrow()
    expect(() => writeRestDeadline('s1', NOW)).not.toThrow()
  })
})

describe('pruneRestDeadlines', () => {
  it('removes rest deadlines of sets outside the active workout and keeps everything else', () => {
    putDeadline('live', String(NOW))
    putDeadline('gone', String(NOW))
    putDeadline('also-gone', String(NOW))
    putStopwatch(String(NOW))
    localStorage.setItem('unrelated', 'x')

    pruneRestDeadlines(new Set(['live']))

    expect(localStorage.getItem(restTimerStorageKey('live'))).not.toBeNull()
    expect(localStorage.getItem(restTimerStorageKey('gone'))).toBeNull()
    expect(localStorage.getItem(restTimerStorageKey('also-gone'))).toBeNull()
    expect(localStorage.getItem(stopwatchStorageKey('e1'))).not.toBeNull()
    expect(localStorage.getItem('unrelated')).toBe('x')
  })

  it('removes every rest deadline when there are no live sets', () => {
    putDeadline('a', String(NOW))
    putDeadline('b', String(NOW))
    pruneRestDeadlines(new Set())
    expect(localStorage.length).toBe(0)
  })

  it('never throws when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => { throw new Error('denied') })
    expect(() => pruneRestDeadlines(new Set())).not.toThrow()
  })
})
