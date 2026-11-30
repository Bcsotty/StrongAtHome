import { formatClock, parseClock } from './domain/clock'
import { formatLoadInput, parseLoadInput } from './domain/loadInput'
import type { ExercisePersonalBests, LoadUnit, MeasurementMode, SetEntry } from './domain/types'
import { formatLoad } from './domain/units'
import { MAX_DURATION_SECONDS, MAX_LOAD_ADJUSTMENT_KG, MAX_REPS } from './domain/validation'
import { usesLoad, usesReps, usesTime } from './measurement'

/** The editable text of one set row. */
export interface RowDraft { reps: string; durationSeconds: string; load: string }

/** Values parsed from a draft. Only the fields the measurement mode uses are present; blank fields are `undefined`. */
export interface RowValues { reps?: number; durationSeconds?: number; loadAdjustmentKg?: number }

export type ParsedRow = { ok: true; values: RowValues } | { ok: false; error: string }

/** The "Previous" column text for the set at the same position last time, or undefined when there is none. */
export function formatPrevious(set: SetEntry | undefined, mode: MeasurementMode, unit: LoadUnit): string | undefined {
  if (!set) return undefined
  const main = usesReps(mode) ? set.reps : set.durationSeconds
  if (main === undefined) return undefined
  const load = usesLoad(mode) && set.loadAdjustmentKg !== undefined ? formatLoad(set.loadAdjustmentKg, unit) : undefined
  if (usesReps(mode)) return load ? `${load} × ${main}` : `${main} reps`
  return load ? `${load} × ${formatClock(main)}` : formatClock(main)
}

export function toRowDraft(set: SetEntry, unit: LoadUnit): RowDraft {
  return {
    reps: set.reps === undefined ? '' : String(set.reps),
    durationSeconds: set.durationSeconds === undefined ? '' : formatClock(set.durationSeconds),
    load: formatLoadInput(set.loadAdjustmentKg, unit),
  }
}

/** The stored values a set carries for the fields its measurement mode uses. */
export function valuesOf(set: SetEntry, mode: MeasurementMode): RowValues {
  const values: RowValues = {}
  if (usesReps(mode)) values.reps = set.reps
  if (usesTime(mode)) values.durationSeconds = set.durationSeconds
  if (usesLoad(mode)) values.loadAdjustmentKg = set.loadAdjustmentKg
  return values
}

const fail = (error: string): ParsedRow => ({ ok: false, error })

/** Validates the row text for the fields `mode` uses. Blank is allowed here; see `requiredMissing`. */
export function parseRowDraft(draft: RowDraft, original: SetEntry, mode: MeasurementMode, unit: LoadUnit): ParsedRow {
  const values: RowValues = {}
  if (usesReps(mode)) {
    const text = draft.reps.trim()
    if (text !== '') {
      const reps = Number(text)
      if (!/^\d+$/.test(text) || reps < 1 || reps > MAX_REPS) return fail(`Enter reps from 1 to ${MAX_REPS}.`)
      values.reps = reps
    } else values.reps = undefined
  }
  if (usesTime(mode)) {
    const text = draft.durationSeconds.trim()
    if (text !== '') {
      const seconds = parseClock(text)
      if (seconds === undefined || seconds < 1 || seconds > MAX_DURATION_SECONDS) {
        return fail(`Enter a time from 0:01 to ${formatClock(MAX_DURATION_SECONDS)}.`)
      }
      values.durationSeconds = seconds
    } else values.durationSeconds = undefined
  }
  if (usesLoad(mode)) {
    const text = draft.load.trim()
    if (text !== '' && !Number.isFinite(Number(text))) return fail('Enter a valid load.')
    const kg = parseLoadInput(text, toRowDraft(original, unit).load, original.loadAdjustmentKg, unit)
    if (kg !== undefined && Math.abs(kg) > MAX_LOAD_ADJUSTMENT_KG) return fail(`Load must be within ±${MAX_LOAD_ADJUSTMENT_KG} kg.`)
    values.loadAdjustmentKg = kg
  }
  return { ok: true, values }
}

/** A message when a set with these values cannot be completed, otherwise undefined. */
export function requiredMissing(values: RowValues, mode: MeasurementMode): string | undefined {
  if (usesReps(mode) && values.reps === undefined) return 'Enter reps to complete this set.'
  if (usesTime(mode) && values.durationSeconds === undefined) return 'Enter a time to complete this set.'
  return undefined
}

/** Negates load text: "" stays "", "15" -> "-15", "-15" -> "15", "+15" -> "-15". Zero is left alone. */
export function flipLoadSign(text: string): string {
  const value = text.trim()
  if (value === '' || (value !== '-' && value !== '+' && Number(value) === 0)) return value
  if (value.startsWith('-') || value.startsWith('−')) return value.slice(1)
  return `-${value.startsWith('+') ? value.slice(1) : value}`
}

/** Which personal bests a completed set beats (against bests that exclude it). */
export function newBestLabels(set: SetEntry, bests: ExercisePersonalBests = {}): string[] {
  const labels: string[] = []
  if (set.reps !== undefined && set.reps > (bests.maxReps ?? 0)) labels.push('Most reps')
  if (set.durationSeconds !== undefined && set.durationSeconds > (bests.longestDurationSeconds ?? 0)) labels.push('Longest time')
  if (set.loadAdjustmentKg !== undefined && set.loadAdjustmentKg > (bests.greatestLoadAdjustmentKg ?? Number.NEGATIVE_INFINITY)) labels.push('Highest load adjustment')
  return labels
}

/** The bests after also counting `set`, so later sets in the same workout are compared against it. */
export function mergeBests(bests: ExercisePersonalBests = {}, set: SetEntry): ExercisePersonalBests {
  return {
    ...bests,
    maxReps: Math.max(bests.maxReps ?? 0, set.reps ?? 0) || bests.maxReps,
    longestDurationSeconds: Math.max(bests.longestDurationSeconds ?? 0, set.durationSeconds ?? 0) || bests.longestDurationSeconds,
    greatestLoadAdjustmentKg: set.loadAdjustmentKg === undefined
      ? bests.greatestLoadAdjustmentKg
      : Math.max(bests.greatestLoadAdjustmentKg ?? Number.NEGATIVE_INFINITY, set.loadAdjustmentKg),
  }
}

/** True when both sets hold the same values for the fields mode records. */
export function sameValues(a: SetEntry, b: SetEntry, mode: MeasurementMode): boolean {
  const x = valuesOf(a, mode)
  const y = valuesOf(b, mode)
  return x.reps === y.reps && x.durationSeconds === y.durationSeconds && x.loadAdjustmentKg === y.loadAdjustmentKg
}
