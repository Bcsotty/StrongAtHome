export const stopwatchStorageKey = (workoutExerciseId: string): string =>
  `strong-at-home-stopwatch:${workoutExerciseId}`

export const restTimerStorageKey = (setId: string): string =>
  `strong-at-home-rest-timer:${setId}`

/** How far into the future a stored timestamp may be before it is treated as corrupt (clock skew allowance). */
export const MAX_FUTURE_SKEW_MS = 60_000
