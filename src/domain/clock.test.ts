import { describe, expect, it } from 'vitest'
import { formatClock, parseClock } from './clock'

describe('formatClock', () => {
  it('formats under an hour as m:ss', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(5)).toBe('0:05')
    expect(formatClock(90)).toBe('1:30')
    expect(formatClock(600)).toBe('10:00')
    expect(formatClock(3599)).toBe('59:59')
  })

  it('formats an hour or more as h:mm:ss', () => {
    expect(formatClock(3600)).toBe('1:00:00')
    expect(formatClock(3725)).toBe('1:02:05')
  })

  it('floors fractions and clamps negative or non-finite values to zero', () => {
    expect(formatClock(89.9)).toBe('1:29')
    expect(formatClock(-5)).toBe('0:00')
    expect(formatClock(Number.NaN)).toBe('0:00')
    expect(formatClock(Number.POSITIVE_INFINITY)).toBe('0:00')
  })
})

describe('parseClock', () => {
  it('parses plain whole seconds', () => {
    expect(parseClock('90')).toBe(90)
    expect(parseClock('0')).toBe(0)
    expect(parseClock('  45 ')).toBe(45)
  })

  it('parses m:ss and h:mm:ss', () => {
    expect(parseClock('1:30')).toBe(90)
    expect(parseClock('0:05')).toBe(5)
    expect(parseClock('12:00')).toBe(720)
    expect(parseClock('1:02:05')).toBe(3725)
    expect(parseClock(' 2:00 ')).toBe(120)
  })

  it('round-trips formatClock output', () => {
    for (const seconds of [0, 1, 59, 60, 90, 3599, 3600, 3725, 86399]) expect(parseClock(formatClock(seconds))).toBe(seconds)
  })

  it('returns undefined for blank or invalid text', () => {
    for (const text of ['', '   ', 'abc', '1:60', '1:5', '1:2:03', '1:02:60', '-5', '1.5', '1:30:', ':30', '1::30', '90s', '9'.repeat(12)]) {
      expect(parseClock(text), text).toBeUndefined()
    }
  })
})
