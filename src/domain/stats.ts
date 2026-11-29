import type { HomeStats, Workout } from './types'

const millisecondsPerDay = 86_400_000

function localCalendarDay(date: Date): number {
  // Use UTC only to number local date labels, so a 23- or 25-hour day still counts once.
  const calendarDate = new Date(0)
  calendarDate.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate())
  return calendarDate.getTime() / millisecondsPerDay
}

export function calculateHomeStats(workouts: readonly Workout[], now: Date): HomeStats {
  const today = localCalendarDay(now)
  const workoutDays = new Set<number>()
  const stats: HomeStats = { completedWorkouts: 0, thisWeek: 0, dayStreak: 0 }
  let latestTime = -Infinity

  for (const { completedAt } of workouts) {
    if (completedAt === undefined) continue
    stats.completedWorkouts++
    const time = Date.parse(completedAt)
    if (!Number.isFinite(time)) continue
    if (time > latestTime) {
      latestTime = time
      stats.lastCompletedAt = completedAt
    }

    const day = localCalendarDay(new Date(time))
    workoutDays.add(day)
    if (day >= today - 6 && day <= today) stats.thisWeek++
  }

  for (let day = workoutDays.has(today) ? today : today - 1; workoutDays.has(day); day--) {
    stats.dayStreak++
  }
  return stats
}
