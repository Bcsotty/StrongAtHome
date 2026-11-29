import { describe, expect, it } from 'vitest'
import type { Workout } from './types'
import { calculateHomeStats } from './stats'

const at = (day: number, hour = 12) => new Date(2026, 10, day, hour)
const completed = (day: number, hour?: number): Workout => {
  const timestamp = at(day, hour).toISOString()
  return { id: timestamp, startedAt: timestamp, completedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }
}

describe('calculateHomeStats', () => {
  it('counts workouts in seven local calendar dates, with at most one streak day per date', () => {
    const today = completed(10, 23)
    const future = completed(11)
    const active = { ...completed(10), id: 'active', completedAt: undefined }

    expect(calculateHomeStats([
      completed(3, 23), completed(4, 0), completed(7), completed(8, 23),
      completed(9), completed(10, 0), today, future, active,
    ], at(10, 1))).toEqual({
      completedWorkouts: 8,
      thisWeek: 6,
      dayStreak: 4,
      lastCompletedAt: future.completedAt,
    })
  })

  it('keeps a streak alive through yesterday when there is no workout today', () => {
    // Use a November week that spans the daylight-saving transition in US time zones.
    expect(calculateHomeStats([completed(2), completed(1), completed(0), completed(-2)], at(3)))
      .toMatchObject({ thisWeek: 4, dayStreak: 3 })
  })

  it('reports zero streak when the last completed workout was before yesterday', () => {
    expect(calculateHomeStats([completed(8), completed(7)], at(10))).toMatchObject({ dayStreak: 0 })
  })

  it('omits a last completion for an empty history', () => {
    expect(calculateHomeStats([], at(10))).toEqual({ completedWorkouts: 0, thisWeek: 0, dayStreak: 0 })
  })
})
