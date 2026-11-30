import { MAX_FUTURE_SKEW_MS } from './timers'
import type { SetEntry, WorkoutExercise } from './types'

export interface ActiveRest {
  setId: string
  workoutExerciseId: string
  label: string
  /** Epoch ms at which the countdown reaches 0. */
  endsAt: number
  /** Rest length in seconds measured from the set's completion (includes any +15s extensions). */
  totalSeconds: number
}

export interface ComputeActiveRestInput {
  entries: WorkoutExercise[]
  sets: SetEntry[]
  now: number
  /** Adjusted deadline (epoch ms) saved by Skip / +15s for a set, if any. */
  storedDeadline: (setId: string) => number | undefined
}

/**
 * The rest in progress, or undefined. The rest belongs to the most recently completed set
 * (planned rows with no `completedAt` never start a rest; the database migration and backup import
 * already stamp legacy sets with `completedAt = createdAt`). `restSecondsAfter` is honoured exactly:
 * 0 means no rest and undefined falls back to the exercise default.
 */
export function computeActiveRest({ entries, sets, now, storedDeadline }: ComputeActiveRestInput): ActiveRest | undefined {
  const entriesById = new Map(entries.map((candidate) => [candidate.id, candidate]))
  let latest: { set: SetEntry; entry: WorkoutExercise; completedAt: number } | undefined
  for (const set of sets) {
    if (set.completedAt === undefined) continue
    const completedAt = Date.parse(set.completedAt)
    // A completion from the future (corrupt data or a wild clock) must not start, or hide, a rest.
    if (!Number.isFinite(completedAt) || completedAt > now + MAX_FUTURE_SKEW_MS) continue
    const entry = entriesById.get(set.workoutExerciseId)
    if (!entry) continue
    if (!latest || completedAt > latest.completedAt) latest = { set, entry, completedAt }
  }
  if (!latest) return undefined

  const { set, entry, completedAt } = latest
  const restSeconds = set.restSecondsAfter ?? entry.defaultRestSeconds
  if (restSeconds === undefined || !(restSeconds > 0)) return undefined

  const stored = storedDeadline(set.id)
  // Skip / +15s only ever write a deadline at or after the completion, so an earlier one is left over from
  // a previous completion of the same set (uncheck, then check again) and must not cancel the new rest.
  const override = stored !== undefined && Number.isFinite(stored) && stored >= completedAt ? stored : undefined
  const endsAt = override ?? completedAt + restSeconds * 1000
  if (endsAt <= now) return undefined
  return {
    setId: set.id,
    workoutExerciseId: entry.id,
    label: entry.exerciseNameSnapshot,
    endsAt,
    totalSeconds: Math.round((endsAt - completedAt) / 1000),
  }
}

/**
 * Sets whose saved Skip / +15s deadline can no longer change anything: the set is not completed, or both the
 * deadline and the set's own rest end are in the past. (Clearing a skip earlier would let the original rest restart.)
 */
export function spentDeadlineSetIds({ entries, sets, now, storedDeadline }: ComputeActiveRestInput): string[] {
  const entriesById = new Map(entries.map((candidate) => [candidate.id, candidate]))
  const spent: string[] = []
  for (const set of sets) {
    const stored = storedDeadline(set.id)
    if (stored === undefined) continue
    if (set.completedAt === undefined) { spent.push(set.id); continue }
    const completedAt = Date.parse(set.completedAt)
    if (!Number.isFinite(completedAt)) continue
    const restSeconds = set.restSecondsAfter ?? entriesById.get(set.workoutExerciseId)?.defaultRestSeconds ?? 0
    if (now >= Math.max(stored, completedAt + Math.max(0, restSeconds) * 1000)) spent.push(set.id)
  }
  return spent
}
