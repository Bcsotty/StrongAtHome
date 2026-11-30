import type {
  Exercise,
  MeasurementMode,
  SetEntryDraft,
  TemplateFolder,
  TemplateSetTarget,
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

export const MAX_REPS = 10_000
export const MAX_DURATION_SECONDS = 86_400
export const MAX_REST_SECONDS = 86_400
export const MAX_DEFAULT_REST_SECONDS = 3_600
export const MAX_ORDER = 100_000
export const MAX_SETS_PER_WORKOUT_EXERCISE = 50
export const MAX_SETS_PER_WORKOUT = 500
export const MAX_LOAD_ADJUSTMENT_KG = 2_000
export const MAX_TEMPLATE_NAME_LENGTH = 80
export const MAX_FOLDER_NAME_LENGTH = 60
export const MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE = 50
export const MAX_TEMPLATE_EXERCISES = 50
export const MAX_TOTAL_TEMPLATE_TARGET_SETS = 20_000
export const DUPLICATE_TEMPLATE_EXERCISES = 'Duplicate exercises are not allowed in a template.'

export function assertTemplateExerciseLimits(exercises: readonly { targetSets: readonly TemplateSetTarget[] }[]): void {
  if (exercises.length > MAX_TEMPLATE_EXERCISES) {
    throw new DomainValidationError([`A template can have at most ${MAX_TEMPLATE_EXERCISES} exercises.`])
  }
  for (const { targetSets } of exercises) {
    if (targetSets.length > MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE) {
      throw new DomainValidationError([`A template exercise can have at most ${MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE} target sets.`])
    }
  }
}

export function assertTotalTemplateTargetSets(count: number): void {
  if (count > MAX_TOTAL_TEMPLATE_TARGET_SETS) {
    throw new DomainValidationError([`The total number of template target sets cannot exceed ${MAX_TOTAL_TEMPLATE_TARGET_SETS}.`])
  }
}

const isNonEmpty = (value: string | undefined): boolean => Boolean(value?.trim())
const isTimestamp = (value: string | undefined): boolean =>
  value !== undefined && Number.isFinite(Date.parse(value))
const isWholeNumberInRange = (value: number | undefined, min: number, max: number): boolean =>
  value !== undefined && Number.isSafeInteger(value) && value >= min && value <= max
const isOptionalText = (value: string | undefined): boolean => value === undefined || typeof value === 'string'

function checkWholeNumber(issues: string[], value: number | undefined, min: number, max: number, invalid: string, tooLarge: string): void {
  if (!isWholeNumberInRange(value, min, max)) {
    issues.push(value !== undefined && Number.isInteger(value) && value > max ? tooLarge : invalid)
  }
}

function checkDefaultRest(issues: string[], value?: number): void {
  if (value !== undefined) checkWholeNumber(issues, value, 0, MAX_REST_SECONDS,
    'Default rest must be a non-negative whole number of seconds.', `Default rest must be at most ${MAX_REST_SECONDS} seconds.`)
}

function checkLoad(issues: string[], value: number | undefined, label: string, invalid: string): void {
  if (value === undefined) return
  if (!Number.isFinite(value)) issues.push(invalid)
  else if (Math.abs(value) > MAX_LOAD_ADJUSTMENT_KG) {
    issues.push(`${label} must be between -${MAX_LOAD_ADJUSTMENT_KG} and ${MAX_LOAD_ADJUSTMENT_KG} kg.`)
  }
}

function checkTargets(issues: string[], targets: TemplateSetTarget[]): void {
  for (const target of targets) {
    if (target.reps !== undefined) checkWholeNumber(issues, target.reps, 1, MAX_REPS,
      'Target reps must be a positive whole number.', `Target reps must be at most ${MAX_REPS}.`)
    if (target.durationSeconds !== undefined) checkWholeNumber(issues, target.durationSeconds, 1, MAX_DURATION_SECONDS,
      'Target duration must be positive whole seconds.', `Target duration must be at most ${MAX_DURATION_SECONDS} seconds.`)
    checkLoad(issues, target.loadAdjustmentKg, 'Target load', 'Target load must be finite.')
    if (target.restSecondsAfter !== undefined) checkWholeNumber(issues, target.restSecondsAfter, 0, MAX_REST_SECONDS,
      'Per-set rest must be a non-negative whole number of seconds.', `Per-set rest must be at most ${MAX_REST_SECONDS} seconds.`)
  }
}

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
  checkWholeNumber(issues, entry.order, 0, MAX_ORDER,
    'Exercise order must be a non-negative integer.', `Exercise order must be at most ${MAX_ORDER}.`)
  if (!isNonEmpty(entry.exerciseNameSnapshot)) issues.push('Exercise name snapshot is required.')
  if (!['reps', 'time', 'reps-load', 'time-load'].includes(entry.measurementModeSnapshot)) {
    issues.push('A valid measurement mode snapshot is required.')
  }
  checkDefaultRest(issues, entry.defaultRestSeconds)
  if (entry.targetSets !== undefined) checkTargets(issues, entry.targetSets)
  return issues
}

export function validateTemplateName(name: string, maxLength = MAX_TEMPLATE_NAME_LENGTH): string[] {
  if (!isNonEmpty(name)) return ['Template name is required.']
  if (name.length > maxLength) return [`Template name must be at most ${maxLength} characters.`]
  return []
}

export function validateWorkoutTemplate(template: WorkoutTemplate, maxNameLength = MAX_TEMPLATE_NAME_LENGTH): string[] {
  const issues = validateTemplateName(template.name, maxNameLength)
  if (!isNonEmpty(template.id)) issues.push('Template ID is required.')
  if (!isTimestamp(template.createdAt) || !isTimestamp(template.updatedAt)) issues.push('Template timestamps must be valid dates.')
  const ids = new Set<string>()
  const catalogIds = new Set<string>()
  for (const [index, exercise] of template.exercises.entries()) {
    if (!isNonEmpty(exercise.id) || ids.has(exercise.id)) issues.push('Template exercise IDs must be unique and non-empty.')
    ids.add(exercise.id)
    catalogIds.add(exercise.exerciseId)
    if (!isNonEmpty(exercise.exerciseId) || !isNonEmpty(exercise.exerciseNameSnapshot)) {
      issues.push('Template exercises must include a catalog ID and name snapshot.')
    }
    if (exercise.order !== index) issues.push('Template exercise order must be sequential.')
    else if (index > MAX_ORDER) issues.push(`Template exercise order must be at most ${MAX_ORDER}.`)
    if (!['reps', 'time', 'reps-load', 'time-load'].includes(exercise.measurementModeSnapshot)) {
      issues.push('Template exercises must have a valid measurement mode.')
    }
    checkDefaultRest(issues, exercise.defaultRestSeconds)
    checkTargets(issues, exercise.targetSets)
  }
  if (catalogIds.size !== template.exercises.length) issues.push(DUPLICATE_TEMPLATE_EXERCISES)
  return issues
}

export function validateTemplateFolder(folder: TemplateFolder): string[] {
  const issues: string[] = []
  if (!isNonEmpty(folder.id)) issues.push('Template folder ID is required.')
  if (!isNonEmpty(folder.name)) issues.push('Folder name is required.')
  else if (folder.name.length > MAX_FOLDER_NAME_LENGTH) {
    issues.push(`Folder name must be at most ${MAX_FOLDER_NAME_LENGTH} characters.`)
  }
  checkWholeNumber(issues, folder.order, 0, MAX_ORDER,
    'Folder order must be a non-negative integer.', `Folder order must be at most ${MAX_ORDER}.`)
  if (!isTimestamp(folder.createdAt) || !isTimestamp(folder.updatedAt)) issues.push('Folder timestamps must be valid dates.')
  return issues
}

export function validateSetEntry(draft: SetEntryDraft, mode: MeasurementMode): string[] {
  const issues: string[] = []
  const usesReps = mode === 'reps' || mode === 'reps-load'
  const usesTime = mode === 'time' || mode === 'time-load'
  const usesLoad = mode === 'reps-load' || mode === 'time-load'

  if (!isNonEmpty(draft.workoutExerciseId)) issues.push('Workout exercise is required.')
  checkWholeNumber(issues, draft.order, 0, MAX_ORDER,
    'Set order must be a non-negative integer.', `Set order must be at most ${MAX_ORDER}.`)
  const completed = draft.completedAt !== undefined
  if (completed && (typeof draft.completedAt !== 'string' || !isTimestamp(draft.completedAt))) {
    issues.push('Set completion timestamp must be a valid date.')
  }
  if (usesReps) {
    if (completed || draft.reps !== undefined) checkWholeNumber(issues, draft.reps, 1, MAX_REPS,
      'Enter a whole-number rep count greater than zero.', `Enter a rep count of at most ${MAX_REPS}.`)
  } else if (draft.reps !== undefined) issues.push('This exercise does not use repetitions.')
  if (usesTime) {
    if (completed || draft.durationSeconds !== undefined) checkWholeNumber(issues, draft.durationSeconds, 1, MAX_DURATION_SECONDS,
      'Enter a duration in whole seconds greater than zero.', `Enter a duration of at most ${MAX_DURATION_SECONDS} seconds.`)
  } else if (draft.durationSeconds !== undefined) issues.push('This exercise does not use duration.')
  if (!usesLoad && draft.loadAdjustmentKg !== undefined) issues.push('This exercise does not use a load adjustment.')
  checkLoad(issues, draft.loadAdjustmentKg, 'Load adjustment', 'Load adjustment must be a finite number.')
  if (draft.restSecondsAfter !== undefined) checkWholeNumber(issues, draft.restSecondsAfter, 0, MAX_REST_SECONDS,
    'Rest override must be a non-negative whole number of seconds.', `Rest override must be at most ${MAX_REST_SECONDS} seconds.`)
  if (!isOptionalText(draft.notes)) issues.push('Set notes must be text.')
  return issues
}

export function assertValid<T>(value: T, validate: (value: T) => string[]): T {
  const issues = validate(value)
  if (issues.length) throw new DomainValidationError(issues)
  return value
}
