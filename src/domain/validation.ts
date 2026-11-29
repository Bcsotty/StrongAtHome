import type {
  Exercise,
  MeasurementMode,
  SetEntryDraft,
  Workout,
  WorkoutExercise,
  WorkoutTemplate,
} from './types'

export class DomainValidationError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(issues.join(' '))
    this.name = 'DomainValidationError'
    this.issues = issues
  }
}

const isNonEmpty = (value: string | undefined): boolean => Boolean(value?.trim())
const isTimestamp = (value: string | undefined): boolean =>
  value !== undefined && Number.isFinite(Date.parse(value))
const isNonNegativeInteger = (value: number): boolean => Number.isInteger(value) && value >= 0
const isOptionalText = (value: string | undefined): boolean => value === undefined || typeof value === 'string'

export function validateExercise(exercise: Exercise): string[] {
  const issues: string[] = []
  if (!isNonEmpty(exercise.id)) issues.push('Exercise ID is required.')
  if (!isNonEmpty(exercise.name)) issues.push('Exercise name is required.')
  if (!['reps', 'time', 'reps-load', 'time-load'].includes(exercise.measurementMode)) {
    issues.push('Choose a valid measurement mode.')
  }
  if (!isOptionalText(exercise.notes) || !isOptionalText(exercise.category)) {
    issues.push('Exercise notes and category must be text.')
  }
  if (exercise.equipment !== undefined && !['Dumbell', 'Barbell', 'Bodyweight'].includes(exercise.equipment)) {
    issues.push('Choose Dumbell, Barbell, or Bodyweight equipment.')
  }
  if (typeof exercise.archived !== 'boolean') issues.push('Archived must be true or false.')
  if (!isTimestamp(exercise.createdAt) || !isTimestamp(exercise.updatedAt)) {
    issues.push('Exercise timestamps must be valid dates.')
  }
  return issues
}

export function validateWorkout(workout: Workout): string[] {
  const issues: string[] = []
  if (!isNonEmpty(workout.id)) issues.push('Workout ID is required.')
  if (!isTimestamp(workout.startedAt) || !isTimestamp(workout.createdAt) || !isTimestamp(workout.updatedAt)) {
    issues.push('Workout timestamps must be valid dates.')
  }
  if (workout.completedAt !== undefined && !isTimestamp(workout.completedAt)) {
    issues.push('Workout completion time must be a valid date.')
  }
  if (workout.completedAt && workout.startedAt && Date.parse(workout.completedAt) < Date.parse(workout.startedAt)) {
    issues.push('Workout completion cannot be before its start.')
  }
  if (!isOptionalText(workout.name) || !isOptionalText(workout.notes)) {
    issues.push('Workout name and notes must be text.')
  }
  return issues
}

export function validateWorkoutExercise(entry: WorkoutExercise): string[] {
  const issues: string[] = []
  if (!isNonEmpty(entry.id) || !isNonEmpty(entry.workoutId) || !isNonEmpty(entry.exerciseId)) {
    issues.push('Workout and exercise IDs are required.')
  }
  if (!isNonNegativeInteger(entry.order)) issues.push('Exercise order must be a non-negative integer.')
  if (!isNonEmpty(entry.exerciseNameSnapshot)) issues.push('Exercise name snapshot is required.')
  if (!['reps', 'time', 'reps-load', 'time-load'].includes(entry.measurementModeSnapshot)) {
    issues.push('A valid measurement mode snapshot is required.')
  }
  if (entry.defaultRestSeconds !== undefined && !isNonNegativeInteger(entry.defaultRestSeconds)) {
    issues.push('Default rest must be a non-negative whole number of seconds.')
  }
  return issues
}

export function validateWorkoutTemplate(template: WorkoutTemplate): string[] {
  const issues: string[] = []
  if (!isNonEmpty(template.id)) issues.push('Template ID is required.')
  if (!isNonEmpty(template.name)) issues.push('Template name is required.')
  if (!isTimestamp(template.createdAt) || !isTimestamp(template.updatedAt)) issues.push('Template timestamps must be valid dates.')
  const ids = new Set<string>()
  for (const [index, exercise] of template.exercises.entries()) {
    if (!isNonEmpty(exercise.id) || ids.has(exercise.id)) issues.push('Template exercise IDs must be unique and non-empty.')
    ids.add(exercise.id)
    if (!isNonEmpty(exercise.exerciseId) || !isNonEmpty(exercise.exerciseNameSnapshot)) {
      issues.push('Template exercises must include a catalog ID and name snapshot.')
    }
    if (exercise.order !== index) issues.push('Template exercise order must be sequential.')
    if (!['reps', 'time', 'reps-load', 'time-load'].includes(exercise.measurementModeSnapshot)) {
      issues.push('Template exercises must have a valid measurement mode.')
    }
    if (exercise.defaultRestSeconds !== undefined && !isNonNegativeInteger(exercise.defaultRestSeconds)) {
      issues.push('Default rest must be a non-negative whole number of seconds.')
    }
    for (const target of exercise.targetSets) {
      if (target.reps !== undefined && (!Number.isInteger(target.reps) || target.reps <= 0)) issues.push('Target reps must be a positive whole number.')
      if (target.durationSeconds !== undefined && (!Number.isInteger(target.durationSeconds) || target.durationSeconds <= 0)) issues.push('Target duration must be positive whole seconds.')
      if (target.loadAdjustmentKg !== undefined && !Number.isFinite(target.loadAdjustmentKg)) issues.push('Target load must be finite.')
      if (target.restSecondsAfter !== undefined && !isNonNegativeInteger(target.restSecondsAfter)) issues.push('Per-set rest must be a non-negative whole number of seconds.')
    }
  }
  return issues
}

export function validateSetEntry(draft: SetEntryDraft, mode: MeasurementMode): string[] {
  const issues: string[] = []
  const usesReps = mode === 'reps' || mode === 'reps-load'
  const usesTime = mode === 'time' || mode === 'time-load'
  const usesLoad = mode === 'reps-load' || mode === 'time-load'

  if (!isNonEmpty(draft.workoutExerciseId)) issues.push('Workout exercise is required.')
  if (!isNonNegativeInteger(draft.order)) issues.push('Set order must be a non-negative integer.')
  if (usesReps && (!Number.isInteger(draft.reps) || (draft.reps ?? 0) <= 0)) {
    issues.push('Enter a whole-number rep count greater than zero.')
  }
  if (!usesReps && draft.reps !== undefined) issues.push('This exercise does not use repetitions.')
  if (usesTime && (!Number.isInteger(draft.durationSeconds) || (draft.durationSeconds ?? 0) <= 0)) {
    issues.push('Enter a duration in whole seconds greater than zero.')
  }
  if (!usesTime && draft.durationSeconds !== undefined) issues.push('This exercise does not use duration.')
  if (!usesLoad && draft.loadAdjustmentKg !== undefined) issues.push('This exercise does not use a load adjustment.')
  if (draft.loadAdjustmentKg !== undefined && !Number.isFinite(draft.loadAdjustmentKg)) {
    issues.push('Load adjustment must be a finite number.')
  }
  if (draft.restSecondsAfter !== undefined && !isNonNegativeInteger(draft.restSecondsAfter)) {
    issues.push('Rest override must be a non-negative whole number of seconds.')
  }
  if (!isOptionalText(draft.notes)) issues.push('Set notes must be text.')
  return issues
}

export function assertValid<T>(value: T, validate: (value: T) => string[]): T {
  const issues = validate(value)
  if (issues.length) throw new DomainValidationError(issues)
  return value
}
