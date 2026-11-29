import type { Workout } from './types'

export function autoWorkoutName(date: Date): string {
  const hour = date.getHours()
  if (hour < 5) return 'Late night workout'
  if (hour < 9) return 'Early morning workout'
  if (hour < 12) return 'Morning workout'
  if (hour < 17) return 'Afternoon workout'
  if (hour < 21) return 'Evening workout'
  return 'Night workout'
}

export function displayWorkoutName(workout: Pick<Workout, 'name' | 'startedAt'>): string {
  return workout.name?.trim() || autoWorkoutName(new Date(workout.startedAt))
}
