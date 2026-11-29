import type { LoadUnit, SetEntry } from './domain/types'
import { formatLoadInput } from './domain/loadInput'

/** Text-field state for logging or editing one set. */
export interface SetForm {
  reps: string
  durationSeconds: string
  load: string
  notes: string
  restAfterSeconds: string
}

export const emptySet: SetForm = { reps: '', durationSeconds: '', load: '', notes: '', restAfterSeconds: '' }

export function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function toSetForm(entry: SetEntry, unit: LoadUnit): SetForm {
  return {
    reps: entry.reps?.toString() ?? '',
    durationSeconds: entry.durationSeconds?.toString() ?? '',
    load: formatLoadInput(entry.loadAdjustmentKg, unit),
    notes: entry.notes ?? '',
    restAfterSeconds: entry.restSecondsAfter?.toString() ?? '',
  }
}
