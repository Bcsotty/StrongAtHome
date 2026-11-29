import { describe, expect, it } from 'vitest'
import { autoWorkoutName, displayWorkoutName } from './workoutNames'

describe('workout names in local time', () => {
  it.each([
    [0, 0, 'Early morning'], [5, 59, 'Early morning'],
    [6, 0, 'Morning'], [11, 59, 'Morning'],
    [12, 0, 'Afternoon'], [16, 59, 'Afternoon'],
    [17, 0, 'Evening'], [20, 59, 'Evening'],
    [21, 0, 'Night'], [23, 59, 'Night'],
  ])('names %s:%s as a %s workout', (hours, minutes, prefix) => {
    expect(autoWorkoutName(new Date(2026, 0, 1, hours, minutes))).toBe(`${prefix} workout`)
  })

  it('trims a stored name', () => {
    expect(displayWorkoutName({ name: '  Strength A  ', startedAt: new Date().toISOString() })).toBe('Strength A')
  })

  it('preserves a stored name from the retired window', () => {
    const startedAt = new Date(2026, 0, 1, 0).toISOString()
    expect(displayWorkoutName({ name: 'Late night workout', startedAt })).toBe('Late night workout')
  })

  it.each([undefined, '', '  '])('uses a legacy workout start when its name is %j', (name) => {
    const startedAt = new Date(2026, 0, 1, 10).toISOString()
    expect(displayWorkoutName({ name, startedAt })).toBe('Morning workout')
  })
})
