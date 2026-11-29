import type { LoadUnit } from './types'
import { fromKilograms, toKilograms } from './units'

const INPUT_DECIMAL_PLACES = 2

/** Text shown in a load input: the stored kilograms in `unit`, rounded to two decimals. */
export function formatLoadInput(valueKg: number | undefined, unit: LoadUnit): string {
  return valueKg === undefined ? '' : Number(fromKilograms(valueKg, unit).toFixed(INPUT_DECIMAL_PLACES)).toString()
}

/**
 * Kilograms for a load input, or undefined when it is blank. Text equal to `initialRaw` (what the
 * input showed when editing began) keeps `originalKg` exactly so a round-trip never drifts.
 */
export function parseLoadInput(raw: string, initialRaw: string, originalKg: number | undefined, unit: LoadUnit): number | undefined {
  const text = raw.trim()
  if (text === '') return undefined
  return text === initialRaw && originalKg !== undefined ? originalKg : toKilograms(Number(text), unit)
}
