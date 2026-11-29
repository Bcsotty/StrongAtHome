import type { LoadUnit } from './types'

const KILOGRAMS_PER_POUND = 0.45359237
const DISPLAY_DECIMAL_PLACES = 2

export function toKilograms(value: number, unit: LoadUnit): number {
  return unit === 'kg' ? value : value * KILOGRAMS_PER_POUND
}

export function fromKilograms(valueKg: number, unit: LoadUnit): number {
  return unit === 'kg' ? valueKg : valueKg / KILOGRAMS_PER_POUND
}

export function formatLoad(valueKg: number | undefined, unit: LoadUnit): string {
  if (valueKg === undefined) return '—'
  if (!Number.isFinite(valueKg)) throw new RangeError('Load must be a finite number.')

  const value = fromKilograms(valueKg, unit)
  const rounded = Number(value.toFixed(DISPLAY_DECIMAL_PLACES))
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${Math.abs(rounded)} ${unit}`
}
