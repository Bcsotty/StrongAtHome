import { describe, expect, it } from 'vitest'
import { formatLastPerformed, formatRelativeDays } from './relativeTime'

// Local-time constructors keep these tests independent of the machine's time zone.
const now = new Date(2026, 10, 29, 15, 30)
const at = (month: number, day: number, hour = 9) => new Date(2026, month, day, hour).toISOString()

describe('formatRelativeDays', () => {
  it('says Today for any time on the same local day', () => {
    expect(formatRelativeDays(at(10, 29, 0), now)).toBe('Today')
    expect(formatRelativeDays(at(10, 29, 23), now)).toBe('Today')
  })

  it('says Yesterday by calendar day, not by 24-hour distance', () => {
    expect(formatRelativeDays(at(10, 28, 23), new Date(2026, 10, 29, 0, 5))).toBe('Yesterday')
    expect(formatRelativeDays(at(10, 28, 0), now)).toBe('Yesterday')
  })

  it('counts days ago', () => {
    expect(formatRelativeDays(at(10, 27), now)).toBe('2 days ago')
    expect(formatRelativeDays(at(10, 16), now)).toBe('13 days ago')
    expect(formatRelativeDays(at(9, 30), now)).toBe('30 days ago')
  })

  it('switches to a calendar date after 30 days', () => {
    const text = formatRelativeDays(at(9, 29), now)
    expect(text).not.toMatch(/ago|Today|Yesterday/)
    expect(text).toContain('2026')
  })

  it('treats a time in the future (clock skew) as Today', () => {
    expect(formatRelativeDays(at(11, 2), now)).toBe('Today')
  })

  it('falls back to Never for an invalid timestamp', () => {
    expect(formatRelativeDays('not a date', now)).toBe('Never')
  })
})

describe('formatLastPerformed', () => {
  it('says Never when a template has not been performed', () => {
    expect(formatLastPerformed(undefined, now)).toBe('Never')
  })

  it('formats a performed date relative to now', () => {
    expect(formatLastPerformed(at(10, 28), now)).toBe('Yesterday')
  })
})
