import { describe, expect, it } from 'vitest'
import type { MeasurementMode } from './domain/types'
import { measurementModeLabel, usesLoad, usesReps, usesTime } from './measurement'

const modes: MeasurementMode[] = ['reps', 'time', 'reps-load', 'time-load']

describe('measurement modes', () => {
  it('describes every mode', () => {
    expect(modes.map(measurementModeLabel)).toEqual(['Reps', 'Time', 'Reps + load', 'Time + load'])
  })

  it('says which fields each mode records', () => {
    expect(modes.map(usesReps)).toEqual([true, false, true, false])
    expect(modes.map(usesTime)).toEqual([false, true, false, true])
    expect(modes.map(usesLoad)).toEqual([false, false, true, true])
  })
})
