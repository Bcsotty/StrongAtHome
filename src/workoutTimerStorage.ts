import { restTimerStorageKey, stopwatchStorageKey } from './domain/timers'

// Timer persistence is best-effort; workout records themselves live in IndexedDB.

function readNumber(key: string): number | undefined {
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isFinite(value) && value > 0 ? value : undefined
  } catch {
    return undefined
  }
}

/** Epoch ms at which this exercise's stopwatch was started, if it is still running. */
export const readStopwatch = (workoutExerciseId: string): number | undefined => readNumber(stopwatchStorageKey(workoutExerciseId))

export function writeStopwatch(workoutExerciseId: string, startedAt: number): void {
  try { localStorage.setItem(stopwatchStorageKey(workoutExerciseId), String(startedAt)) } catch { /* best effort */ }
}

export function clearStopwatch(workoutExerciseId: string): void {
  try { localStorage.removeItem(stopwatchStorageKey(workoutExerciseId)) } catch { /* best effort */ }
}

/** A Skip / +15s deadline (epoch ms) saved for this set, if any. */
export const readRestDeadline = (setId: string): number | undefined => readNumber(restTimerStorageKey(setId))
