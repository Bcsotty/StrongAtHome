import type { Exercise, LoadUnit, MeasurementMode, TemplateInput, TemplateSetTarget, WorkoutTemplate } from './domain/types'
import { formatLoadInput, parseLoadInput } from './domain/loadInput'
import {
  MAX_DURATION_SECONDS, MAX_LOAD_ADJUSTMENT_KG, MAX_REPS, MAX_REST_SECONDS, MAX_TEMPLATE_NAME_LENGTH,
  MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE,
} from './domain/validation'
import { usesLoad, usesReps, usesTime } from './measurement'

/** Text-field state for the template editor. Numbers stay strings until `buildTemplateInput`. */
export interface SetDraft {
  reps: string
  durationSeconds: string
  /** In the user's load unit. */
  load: string
  /** What `load` showed when the set was loaded, so an untouched load keeps its exact kilograms. */
  initialLoad: string
  originalLoadKg?: number
  /** Not editable in the template editor; carried through so editing never drops it. */
  restSecondsAfter?: number
}

export interface ExerciseDraft {
  /** Catalog exercise ID. A template holds each exercise at most once, so it doubles as the key. */
  exerciseId: string
  name: string
  mode: MeasurementMode
  restSeconds: string
  sets: SetDraft[]
  /** The original template has additional sets that are not shown in the editor. */
  truncatedTargets?: boolean
}

export interface TemplateDraft {
  name: string
  folderId?: string
  exercises: ExerciseDraft[]
}

export type EditableSetField = 'reps' | 'durationSeconds' | 'load'

export type TemplateDraftAction =
  | { type: 'load'; draft: TemplateDraft }
  | { type: 'name'; value: string }
  | { type: 'folder'; value: string }
  | { type: 'addExercises'; exercises: Array<Pick<Exercise, 'id' | 'name' | 'measurementMode'>> }
  | { type: 'removeExercise'; key: string }
  | { type: 'moveExercise'; key: string; direction: -1 | 1 }
  | { type: 'rest'; key: string; value: string }
  | { type: 'addSet'; key: string }
  | { type: 'removeSet'; key: string; index: number }
  | { type: 'updateSet'; key: string; index: number; field: EditableSetField; value: string }

export type BuildResult = { ok: true; input: TemplateInput } | { ok: false; errors: string[] }

const blankSet = (): SetDraft => ({ reps: '', durationSeconds: '', load: '', initialLoad: '' })

export const emptyDraft = (folderId?: string): TemplateDraft => ({ name: '', ...(folderId && { folderId }), exercises: [] })

export function draftFromTemplate(template: WorkoutTemplate, unit: LoadUnit): TemplateDraft {
  return {
    name: template.name,
    ...(template.folderId !== undefined && { folderId: template.folderId }),
    exercises: template.exercises.map((exercise) => ({
      exerciseId: exercise.exerciseId,
      name: exercise.exerciseNameSnapshot,
      mode: exercise.measurementModeSnapshot,
      restSeconds: exercise.defaultRestSeconds?.toString() ?? '',
      ...(exercise.targetSets.length > MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE && { truncatedTargets: true }),
      sets: exercise.targetSets.slice(0, MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE).map((target): SetDraft => {
        const load = formatLoadInput(target.loadAdjustmentKg, unit)
        return {
          reps: target.reps?.toString() ?? '',
          durationSeconds: target.durationSeconds?.toString() ?? '',
          load,
          initialLoad: load,
          ...(target.loadAdjustmentKg !== undefined && { originalLoadKg: target.loadAdjustmentKg }),
          ...(target.restSecondsAfter !== undefined && { restSecondsAfter: target.restSecondsAfter }),
        }
      }),
    })),
  }
}

function changeExercise(draft: TemplateDraft, key: string, change: (exercise: ExerciseDraft) => ExerciseDraft): TemplateDraft {
  return { ...draft, exercises: draft.exercises.map((exercise) => exercise.exerciseId === key ? change(exercise) : exercise) }
}

export function templateDraftReducer(draft: TemplateDraft, action: TemplateDraftAction): TemplateDraft {
  switch (action.type) {
    case 'load':
      return action.draft
    case 'name':
      return { ...draft, name: action.value }
    case 'folder':
      return { name: draft.name, exercises: draft.exercises, ...(action.value && { folderId: action.value }) }
    case 'addExercises': {
      const present = new Set(draft.exercises.map((exercise) => exercise.exerciseId))
      const added = action.exercises
        .filter((exercise) => !present.has(exercise.id))
        .map((exercise): ExerciseDraft => ({
          exerciseId: exercise.id, name: exercise.name, mode: exercise.measurementMode, restSeconds: '', sets: [blankSet()],
        }))
      return { ...draft, exercises: [...draft.exercises, ...added] }
    }
    case 'removeExercise':
      return { ...draft, exercises: draft.exercises.filter((exercise) => exercise.exerciseId !== action.key) }
    case 'moveExercise': {
      const from = draft.exercises.findIndex((exercise) => exercise.exerciseId === action.key)
      const to = from + action.direction
      if (from < 0 || to < 0 || to >= draft.exercises.length) return draft
      const exercises = [...draft.exercises]
      ;[exercises[from], exercises[to]] = [exercises[to], exercises[from]]
      return { ...draft, exercises }
    }
    case 'rest':
      return changeExercise(draft, action.key, (exercise) => ({ ...exercise, restSeconds: action.value }))
    case 'addSet':
      return changeExercise(draft, action.key, (exercise) => exercise.sets.length >= MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE ? exercise : {
        ...exercise, sets: [...exercise.sets, { ...(exercise.sets.at(-1) ?? blankSet()) }],
      })
    case 'removeSet':
      return changeExercise(draft, action.key, (exercise) => exercise.sets.length <= 1 ? exercise : {
        ...exercise, sets: exercise.sets.filter((_, index) => index !== action.index),
      })
    case 'updateSet':
      return changeExercise(draft, action.key, (exercise) => ({
        ...exercise,
        sets: exercise.sets.map((set, index) => index === action.index ? { ...set, [action.field]: action.value } : set),
      }))
  }
}

/** A whole number from text, or undefined when the text is blank, fractional or not a number. */
function parseWhole(text: string, min: number, max: number): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const value = Number(trimmed)
  return Number.isInteger(value) && value >= min && value <= max ? value : undefined
}

/** Targets are optional: a blank field is left out of the target, and only entered values are validated. */
function buildTarget(set: SetDraft, mode: MeasurementMode, unit: LoadUnit, label: string, errors: string[]): TemplateSetTarget {
  const target: TemplateSetTarget = {}
  if (usesReps(mode) && set.reps.trim() !== '') {
    const reps = parseWhole(set.reps, 1, MAX_REPS)
    if (reps === undefined) errors.push(`${label}: enter reps from 1 to ${MAX_REPS}.`)
    else target.reps = reps
  }
  if (usesTime(mode) && set.durationSeconds.trim() !== '') {
    const seconds = parseWhole(set.durationSeconds, 1, MAX_DURATION_SECONDS)
    if (seconds === undefined) errors.push(`${label}: enter whole seconds from 1 to ${MAX_DURATION_SECONDS}.`)
    else target.durationSeconds = seconds
  }
  if (usesLoad(mode)) {
    const loadKg = parseLoadInput(set.load, set.initialLoad, set.originalLoadKg, unit)
    if (loadKg !== undefined && !Number.isFinite(loadKg)) errors.push(`${label}: enter a valid load.`)
    else if (loadKg !== undefined && Math.abs(loadKg) > MAX_LOAD_ADJUSTMENT_KG) {
      errors.push(`${label}: load must be between -${MAX_LOAD_ADJUSTMENT_KG} and ${MAX_LOAD_ADJUSTMENT_KG} kg.`)
    } else if (loadKg !== undefined) target.loadAdjustmentKg = loadKg
  }
  if (set.restSecondsAfter !== undefined) target.restSecondsAfter = set.restSecondsAfter
  return target
}

/** Validates the draft the way the repository will, but with messages that point at the field to fix. */
export function buildTemplateInput(draft: TemplateDraft, unit: LoadUnit): BuildResult {
  const errors: string[] = []
  const name = draft.name.trim()
  if (!name) errors.push('Enter a template name.')
  else if (name.length > MAX_TEMPLATE_NAME_LENGTH) errors.push(`Template name must be at most ${MAX_TEMPLATE_NAME_LENGTH} characters.`)
  if (draft.exercises.length === 0) errors.push('Add at least one exercise.')

  const exercises = draft.exercises.map((exercise) => {
    const targetSets = exercise.sets.map((set, index) => buildTarget(set, exercise.mode, unit, `${exercise.name}, set ${index + 1}`, errors))
    const restText = exercise.restSeconds.trim()
    const rest = restText === '' ? undefined : parseWhole(restText, 0, MAX_REST_SECONDS)
    if (restText !== '' && rest === undefined) {
      errors.push(`${exercise.name}: rest must be a whole number of seconds from 0 to ${MAX_REST_SECONDS}.`)
    }
    return { exerciseId: exercise.exerciseId, targetSets, ...(rest !== undefined && { defaultRestSeconds: rest }) }
  })

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, input: { name, ...(draft.folderId !== undefined && { folderId: draft.folderId }), exercises } }
}
