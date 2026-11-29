export type MeasurementMode = 'reps' | 'time' | 'reps-load' | 'time-load'
export type LoadUnit = 'kg' | 'lb'
export type Equipment = 'Dumbell' | 'Barbell' | 'Bodyweight'
export type ThemePreference = 'light' | 'dark'

export interface Exercise {
  id: string
  name: string
  notes?: string
  measurementMode: MeasurementMode
  category?: string
  equipment?: Equipment
  archived: boolean
  createdAt: string
  updatedAt: string
}

export interface Workout {
  id: string
  templateId?: string
  name?: string
  startedAt: string
  completedAt?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface WorkoutExercise {
  id: string
  workoutId: string
  exerciseId: string
  order: number
  notes?: string
  exerciseNameSnapshot: string
  measurementModeSnapshot: MeasurementMode
  targetSets?: TemplateSetTarget[]
  defaultRestSeconds?: number
}

export interface TemplateSetTarget {
  reps?: number
  durationSeconds?: number
  loadAdjustmentKg?: number
  restSecondsAfter?: number
}

export interface WorkoutTemplateExercise {
  id: string
  exerciseId: string
  order: number
  exerciseNameSnapshot: string
  measurementModeSnapshot: MeasurementMode
  targetSets: TemplateSetTarget[]
  defaultRestSeconds?: number
}

export interface WorkoutTemplate {
  id: string
  name: string
  folderId?: string
  exercises: WorkoutTemplateExercise[]
  createdAt: string
  updatedAt: string
}

export interface TemplateFolder {
  id: string
  name: string
  order: number
  createdAt: string
  updatedAt: string
}

export interface TemplateExerciseInput {
  exerciseId: string
  targetSets: TemplateSetTarget[]
  defaultRestSeconds?: number
}

export interface TemplateInput {
  name: string
  folderId?: string
  exercises: TemplateExerciseInput[]
}

export interface TemplateSummary {
  template: WorkoutTemplate
  lastPerformedAt?: string
}

export interface ExercisePersonalBests {
  completedSetCount?: number
  totalReps?: number
  totalDurationSeconds?: number
  maxReps?: number
  longestDurationSeconds?: number
  greatestLoadAdjustmentKg?: number
}

/** loadAdjustmentKg is normalized to kilograms; undefined means no load was recorded. */
export interface SetEntry {
  id: string
  workoutExerciseId: string
  order: number
  reps?: number
  durationSeconds?: number
  loadAdjustmentKg?: number
  /** Applied rest duration after this set; forms may leave it blank to inherit the exercise/app default. */
  restSecondsAfter?: number
  notes?: string
  /** Defined when the user checks the set as done (logged); undefined for a planned row in an in-progress workout, which may be blank or partial. */
  completedAt?: string
  createdAt: string
  updatedAt: string
}

export interface AppPreferences {
  id: 'app'
  loadUnit: LoadUnit
  defaultRestSeconds?: number
  starterExerciseIds?: string[]
  theme?: ThemePreference
}

export interface WorkoutSummary {
  workout: Workout
  exerciseNames: string[]
  exerciseCount: number
  setCount: number
  durationSeconds?: number
}

export interface WorkoutDetailExercise {
  entry: WorkoutExercise
  sets: SetEntry[]
}

export interface WorkoutDetail {
  workout: Workout
  exercises: WorkoutDetailExercise[]
}

export interface ExerciseHistorySession {
  workout: Workout
  entry: WorkoutExercise
  sets: SetEntry[]
}

export interface HomeStats {
  completedWorkouts: number
  thisWeek: number
  dayStreak: number
  lastCompletedAt?: string
}

export interface BackupData {
  exercises: Exercise[]
  workouts: Workout[]
  workoutExercises: WorkoutExercise[]
  sets: SetEntry[]
  templates: WorkoutTemplate[]
  templateFolders: TemplateFolder[]
  preferences?: AppPreferences
}

export interface BackupFile {
  app: 'strong-at-home'
  formatVersion: 1 | 2 | 3
  exportedAt: string
  data: BackupData
}

/** The on-disk v1 format predates template folders. */
export type BackupFileInput = BackupFile | (Omit<BackupFile, 'formatVersion' | 'data'> & {
  formatVersion: 1
  data: Omit<BackupData, 'templateFolders'> & { templateFolders?: undefined }
})

export type ImportMode = 'merge' | 'replace'

export interface BackupPreview {
  exercises: number
  workouts: number
  completedWorkouts: number
  sets: number
  templates: number
  exportedAt: string
  conflicts: number
}

export interface SetEntryDraft {
  workoutExerciseId: string
  order: number
  reps?: number
  durationSeconds?: number
  loadAdjustmentKg?: number
  restSecondsAfter?: number
  notes?: string
  /** Defined when the user checks the set as done (logged); undefined for a planned row in an in-progress workout, which may be blank or partial. */
  completedAt?: string
}
