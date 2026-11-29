import { describe, expect, it } from 'vitest'
import { starterExercises } from './starterExercises'
import { bodyPartCategories } from './bodyParts'

describe('starter exercise catalog', () => {
  it('includes common movements across all supported equipment types and measurement modes', () => {
    expect(starterExercises.length).toBeGreaterThanOrEqual(15)
    expect(new Set(starterExercises.map(({ equipment }) => equipment))).toEqual(new Set(['Dumbell', 'Barbell', 'Bodyweight']))
    expect(new Set(starterExercises.map(({ measurementMode }) => measurementMode))).toEqual(new Set(['reps', 'time', 'reps-load']))
    expect(starterExercises.some(({ name }) => name === 'Push-up')).toBe(true)
    expect(starterExercises.some(({ name }) => name === 'Barbell bench press')).toBe(true)
    expect(starterExercises.some(({ name }) => name === 'Dumbbell goblet squat')).toBe(true)
    expect(new Set(starterExercises.map(({ category }) => category))).toEqual(new Set(bodyPartCategories))
  })
})
