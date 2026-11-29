export const stopwatchStorageKey = (workoutExerciseId: string): string =>
  `strong-at-home-stopwatch:${workoutExerciseId}`

export const restTimerStorageKey = (setId: string): string =>
  `strong-at-home-rest-timer:${setId}`
