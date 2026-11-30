import { MAX_FUTURE_SKEW_MS, restTimerStorageKey, stopwatchStorageKey } from './domain/timers'
import { MAX_DEFAULT_REST_SECONDS } from './domain/validation'

// Timer persistence is best-effort; workout records themselves live in IndexedDB.
// localStorage can be edited or corrupted, so every stored value is range-checked before it drives a timer.

const MAX_STOPWATCH_AGE_MS = 24 * 3_600_000
/** The furthest ahead a Skip / +15s deadline may sit: twice the longest default rest, but at least two hours. */
const MAX_REST_AHEAD_MS = Math.max(MAX_DEFAULT_REST_SECONDS * 2 * 1000, 2 * 3_600_000)
const REST_KEY_PREFIX = restTimerStorageKey('')

function readNumber(key: string): number | undefined {
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isSafeInteger(value) && value > 0 ? value : undefined
  } catch {
    return undefined
  }
}

/** Epoch ms at which this exercise's stopwatch was started, if it is still running and plausible. */
export function readStopwatch(workoutExerciseId: string, now = Date.now()): number | undefined {
  const startedAt = readNumber(stopwatchStorageKey(workoutExerciseId))
  if (startedAt === undefined || startedAt > now + MAX_FUTURE_SKEW_MS || startedAt < now - MAX_STOPWATCH_AGE_MS) return undefined
  return startedAt
}

export function writeStopwatch(workoutExerciseId: string, startedAt: number): void {
  try { localStorage.setItem(stopwatchStorageKey(workoutExerciseId), String(startedAt)) } catch { /* best effort */ }
}

export function clearStopwatch(workoutExerciseId: string): void {
  try { localStorage.removeItem(stopwatchStorageKey(workoutExerciseId)) } catch { /* best effort */ }
}

/** A Skip / +15s deadline (epoch ms) saved for this set, if any and not implausibly far ahead. */
export function readRestDeadline(setId: string, now = Date.now()): number | undefined {
  const deadline = readNumber(restTimerStorageKey(setId))
  return deadline === undefined || deadline > now + MAX_REST_AHEAD_MS ? undefined : deadline
}

export function writeRestDeadline(setId: string, deadline: number): void {
  try { localStorage.setItem(restTimerStorageKey(setId), String(deadline)) } catch { /* best effort */ }
}

export function clearRestDeadline(setId: string): void {
  try { localStorage.removeItem(restTimerStorageKey(setId)) } catch { /* best effort */ }
}

/** Removes the saved rest deadline of every set that is not in `liveSetIds` (leftovers from deleted sets and workouts). */
export function pruneRestDeadlines(liveSetIds: ReadonlySet<string>): void {
  try {
    const stale: string[] = []
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(REST_KEY_PREFIX) && !liveSetIds.has(key.slice(REST_KEY_PREFIX.length))) stale.push(key)
    }
    for (const key of stale) localStorage.removeItem(key)
  } catch { /* best effort */ }
}