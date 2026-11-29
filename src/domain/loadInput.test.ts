import { describe, expect, it } from 'vitest'
import { formatLoadInput, parseLoadInput } from './loadInput'

describe('formatLoadInput', () => {
  it('returns an empty string when there is no load', () => {
    expect(formatLoadInput(undefined, 'kg')).toBe('')
  })

  it('shows kilograms unchanged', () => {
    expect(formatLoadInput(20, 'kg')).toBe('20')
    expect(formatLoadInput(-10, 'kg')).toBe('-10')
  })

  it('rounds pounds to two decimals without trailing zeros', () => {
    expect(formatLoadInput(20, 'lb')).toBe('44.09')
    expect(formatLoadInput(0.45359237 * 45, 'lb')).toBe('45')
  })
})

describe('parseLoadInput', () => {
  it('returns undefined for blank input', () => {
    expect(parseLoadInput('  ', '44.09', 20, 'lb')).toBeUndefined()
  })

  it('keeps the stored kilograms exactly when the text is unchanged', () => {
    expect(parseLoadInput('44.09', '44.09', 20, 'lb')).toBe(20)
    expect(parseLoadInput(' 44.09 ', '44.09', 20, 'lb')).toBe(20)
  })

  it('converts to kilograms when the text changed', () => {
    expect(parseLoadInput('50', '44.09', 20, 'lb')).toBeCloseTo(22.679618, 5)
    expect(parseLoadInput('12.5', '', undefined, 'kg')).toBe(12.5)
  })
})
