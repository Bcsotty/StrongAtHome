import type {
  AppPreferences,
  BackupData,
  BackupFile,
  BackupFileInput,
  BackupPreview,
  Exercise,
  LoadUnit,
  SetEntry,
  TemplateFolder,
  TemplateSetTarget,
  Workout,
  WorkoutExercise,
  WorkoutTemplate,
  WorkoutTemplateExercise,
} from '../domain/types'
import { fromKilograms } from '../domain/units'
import {
  assertTotalTemplateTargetSets, MAX_REST_SECONDS, MAX_TEMPLATE_EXERCISES, MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE,
  validateExercise, validateSetEntry, validateTemplateFolder, validateWorkout, validateWorkoutExercise, validateWorkoutTemplate,
} from '../domain/validation'

export const MAX_BACKUP_BYTES = 20 * 1024 * 1024
export const MAX_BACKUP_DEPTH = 8
export const BACKUP_RECORD_LIMITS = {
  exercises: 5_000,
  workouts: 20_000,
  workoutExercises: 200_000,
  sets: 1_000_000,
  templates: 1_000,
  templateFolders: 1_000,
  templateExercises: MAX_TEMPLATE_EXERCISES,
  targetSets: 1_000,
  starterExerciseIds: 5_000,
} as const
export const BACKUP_TEXT_LIMITS = { id: 100, name: 200, notes: 5_000, timestamp: 100 } as const

const oversizedBackup = 'The backup is too large to import (20 MiB limit).'
const excessiveNesting = `Backup nesting exceeds the limit of ${MAX_BACKUP_DEPTH} levels.`
const invalidJson = 'The file is not valid JSON.'
const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype'])

type Check = (value: unknown, path: string) => void

function fail(path: string, issue: string): never {
  throw new Error(`${path}: ${issue}`)
}

function checkObject(value: unknown, path: string): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(path, 'Expected an object.')
  }
}

function checkRecord<T>(value: unknown, path: string, fields: { [K in keyof T]-?: Check }): T {
  checkObject(value, path)
  for (const key of Object.keys(fields) as (keyof T & string)[]) {
    fields[key](Object.hasOwn(value, key) ? value[key] : undefined, `${path}.${key}`)
  }
  return value as T
}

function checkStructure(value: unknown, depth = 1, seen = new WeakMap<object, number>()): void {
  if (typeof value === 'string' && value.length > BACKUP_TEXT_LIMITS.notes) {
    throw new Error(`Backup text must have at most ${BACKUP_TEXT_LIMITS.notes} characters.`)
  }
  if (value === null || typeof value !== 'object') return
  if (depth > MAX_BACKUP_DEPTH) throw new Error(excessiveNesting)
  if ((seen.get(value) ?? 0) >= depth) return
  seen.set(value, depth)
  if (Array.isArray(value) && value.length > BACKUP_RECORD_LIMITS.sets) {
    throw new Error(`Backup arrays must have at most ${BACKUP_RECORD_LIMITS.sets} records.`)
  }
  for (const key of Object.keys(value)) {
    if (forbiddenKeys.has(key)) throw new Error(`Backup contains the forbidden key "${key}".`)
    checkStructure((value as Record<string, unknown>)[key], depth + 1, seen)
  }
}

function arrayOf(max: number, check: Check): Check {
  return (value, path) => {
    if (!Array.isArray(value)) fail(path, 'Expected an array.')
    if (value.length > max) fail(path, `Expected at most ${max} records.`)
    for (let index = 0; index < value.length; index++) check(value[index], `${path}[${index + 1}]`)
  }
}

function optional(check: Check): Check {
  return (value, path) => { if (value !== undefined) check(value, path) }
}

function boundedText(value: unknown, path: string, max: number): asserts value is string {
  if (typeof value !== 'string') fail(path, 'Expected text.')
  if (value.length > max) fail(path, `Expected at most ${max} characters.`)
}

function nonEmptyText(value: unknown, path: string, max: number): asserts value is string {
  boundedText(value, path, max)
  if (!value.trim()) fail(path, 'Expected non-empty text.')
}

const id: Check = (value, path) => {
  nonEmptyText(value, path, BACKUP_TEXT_LIMITS.id)
  if (forbiddenKeys.has(value) || Object.hasOwn(Object.prototype, value)) {
    fail(path, `The ID "${value}" is reserved. Choose a different ID.`)
  }
}
const name: Check = (value, path) => nonEmptyText(value, path, BACKUP_TEXT_LIMITS.name)
const optionalName = optional((value, path) => boundedText(value, path, BACKUP_TEXT_LIMITS.name))
const notes = optional((value, path) => boundedText(value, path, BACKUP_TEXT_LIMITS.notes))
const timestamp: Check = (value, path) => {
  boundedText(value, path, BACKUP_TEXT_LIMITS.timestamp)
  if (!Number.isFinite(Date.parse(value))) fail(path, 'Expected a valid date.')
}
const number: Check = (value, path) => {
  if (typeof value !== 'number') fail(path, 'Expected a number.')
}
const preferenceRest: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_REST_SECONDS) {
    fail(path, `Enter a whole number of seconds from 0 to ${MAX_REST_SECONDS}.`)
  }
}
const boolean: Check = (value, path) => { if (typeof value !== 'boolean') fail(path, 'Expected true or false.') }

function oneOf(...options: string[]): Check {
  return (value, path) => {
    if (typeof value !== 'string' || !options.includes(value)) fail(path, `Expected ${options.join(' or ')}.`)
  }
}

function validateIssues(path: string, issues: string[]): void {
  if (issues.length) fail(path, issues.join(' '))
}

const timestamps = { createdAt: timestamp, updatedAt: timestamp }
const exerciseSnapshot = {
  id,
  exerciseId: id,
  order: number,
  exerciseNameSnapshot: name,
  measurementModeSnapshot: oneOf('reps', 'time', 'reps-load', 'time-load'),
  defaultRestSeconds: optional(number),
}
const checkSetTarget: Check = (value, path) => {
  checkRecord<TemplateSetTarget>(value, path, {
    reps: optional(number), durationSeconds: optional(number),
    loadAdjustmentKg: optional(number), restSecondsAfter: optional(number),
  })
}
const setTargets = arrayOf(BACKUP_RECORD_LIMITS.targetSets, checkSetTarget)
const templateSetTargets = arrayOf(MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE, checkSetTarget)

const checkExercises = arrayOf(BACKUP_RECORD_LIMITS.exercises, (value, path) => {
  const record = checkRecord<Exercise>(value, path, {
    ...timestamps, id, name, archived: boolean,
    notes, category: optionalName, equipment: optional(oneOf('Dumbell', 'Barbell', 'Bodyweight')),
    measurementMode: exerciseSnapshot.measurementModeSnapshot,
  })
  validateIssues(path, validateExercise(record))
})

const checkWorkouts = arrayOf(BACKUP_RECORD_LIMITS.workouts, (value, path) => {
  const record = checkRecord<Workout>(value, path, {
    ...timestamps, id, startedAt: timestamp, completedAt: optional(timestamp),
    name: optionalName, notes, templateId: optional(id),
  })
  validateIssues(path, validateWorkout(record))
})

function templateCheck(): Check {
  let totalTargetSets = 0
  return arrayOf(BACKUP_RECORD_LIMITS.templates, (value, path) => {
    const record = checkRecord<WorkoutTemplate>(value, path, {
      ...timestamps, id, name, folderId: optional(id),
      exercises: arrayOf(BACKUP_RECORD_LIMITS.templateExercises, (entry, entryPath) => {
        checkRecord<WorkoutTemplateExercise>(entry, entryPath, {
          ...exerciseSnapshot,
          targetSets: (targets, targetsPath) => {
            if (Array.isArray(targets) && targets.length <= MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE) {
              totalTargetSets += targets.length
              assertTotalTemplateTargetSets(totalTargetSets)
            }
            templateSetTargets(targets, targetsPath)
          },
        })
      }),
    })
    validateIssues(path, validateWorkoutTemplate(record, BACKUP_TEXT_LIMITS.name))
  })
}

const checkPreferences = optional((value, path) => {
  checkRecord<AppPreferences>(value, path, {
    id: oneOf('app'), loadUnit: oneOf('kg', 'lb'), theme: optional(oneOf('light', 'dark')),
    defaultRestSeconds: optional(preferenceRest), starterExerciseIds: optional(arrayOf(BACKUP_RECORD_LIMITS.starterExerciseIds, id)),
  })
})

const checkTemplateFolders = arrayOf(BACKUP_RECORD_LIMITS.templateFolders, (value, path) => {
  const record = checkRecord<TemplateFolder>(value, path, { ...timestamps, id, name, order: number })
  validateIssues(path, validateTemplateFolder(record))
})

const recordStores = ['exercises', 'workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders'] as const

/** Validates backup records. The repository checks links against the final, possibly merged dataset. */
export function assertValidBackup(value: unknown): asserts value is BackupFileInput {
  checkObject(value, 'Backup')
  if (value.app !== 'strong-at-home') fail('Backup', 'This is not a strong-at-home backup.')
  const { formatVersion } = value
  if (formatVersion !== 1 && formatVersion !== 2 && formatVersion !== 3) {
    fail('Backup', 'Unsupported format version. Expected version 1, 2, or 3.')
  }
  timestamp(value.exportedAt, 'exportedAt')
  const entries = new Map<string, WorkoutExercise>()
  const data = checkRecord<BackupFileInput['data']>(value.data, 'data', {
    exercises: checkExercises,
    workouts: checkWorkouts,
    workoutExercises: arrayOf(BACKUP_RECORD_LIMITS.workoutExercises, (entry, path) => {
      const record = checkRecord<WorkoutExercise>(entry, path, {
        ...exerciseSnapshot, workoutId: id, notes, targetSets: optional(setTargets),
      })
      validateIssues(path, validateWorkoutExercise(record))
      entries.set(record.id, record)
    }),
    sets: arrayOf(BACKUP_RECORD_LIMITS.sets, (set, path) => {
      const record = checkRecord<SetEntry>(set, path, {
        ...timestamps, id, workoutExerciseId: id, order: number,
        reps: optional(number), durationSeconds: optional(number), loadAdjustmentKg: optional(number),
        restSecondsAfter: optional(number), notes, completedAt: optional(timestamp),
      })
      // A partial merge backup may refer to a snapshot that only exists in the destination.
      const mode = entries.get(record.workoutExerciseId)?.measurementModeSnapshot
        ?? (record.durationSeconds !== undefined
          ? (record.loadAdjustmentKg === undefined ? 'time' : 'time-load')
          : (record.loadAdjustmentKg === undefined ? 'reps' : 'reps-load'))
      validateIssues(path, validateSetEntry(normalizeSetCompletion(record, formatVersion), mode))
    }),
    templates: templateCheck(),
    templateFolders: formatVersion === 1 ? optional(checkTemplateFolders) : checkTemplateFolders,
    preferences: checkPreferences,
  })
  // Known arrays are size-checked before walking unrecognized fields.
  checkStructure(value)
  for (const store of recordStores) {
    const ids = new Set<string>()
    for (const { id } of data[store] ?? []) {
      if (ids.has(id)) fail(`data.${store}`, `Duplicate record ID "${id}".`)
      ids.add(id)
    }
  }
}

function normalizeSetCompletion(set: SetEntry, version: BackupFileInput['formatVersion']): SetEntry {
  return version !== 3 && set.completedAt === undefined ? { ...set, completedAt: set.createdAt } : set
}

export function normalizeBackup(value: unknown): BackupFile {
  assertValidBackup(value)
  const { data, formatVersion } = value
  const sets = formatVersion === 3 ? data.sets : data.sets.map((set) => normalizeSetCompletion(set, formatVersion))
  return { ...value, data: { ...data, sets, templateFolders: data.templateFolders ?? [] } }
}

export function serializeBackup(backup: BackupFileInput): string {
  return JSON.stringify(backup, null, 2)
}

// Count UTF-8 bytes and container depth before JSON.parse allocates the object graph.
// Leave full syntax validation to JSON.parse.
function checkJsonLimits(text: string): string | undefined {
  if (text.length > MAX_BACKUP_BYTES) return oversizedBackup
  let bytes = text.length
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x80) {
      bytes += code < 0x800 ? 1 : 2
      // A paired low surrogate completes a four-byte code point, not two three-byte ones.
      if (code >= 0xdc00 && code <= 0xdfff) {
        const previous = text.charCodeAt(i - 1)
        if (previous >= 0xd800 && previous <= 0xdbff) bytes -= 2
      }
    }
    if (inString) {
      if (escaped) escaped = false
      else if (text[i] === '\\') escaped = true
      else if (text[i] === '"') inString = false
    } else if (text[i] === '"') {
      inString = true
    } else if (text[i] === '[' || text[i] === '{') {
      if (++depth > MAX_BACKUP_DEPTH) return excessiveNesting
    } else if (text[i] === ']' || text[i] === '}') {
      if (--depth < 0) return invalidJson
    }
    if (bytes > MAX_BACKUP_BYTES) return oversizedBackup
  }
}

export function parseBackup(text: string): { ok: true; backup: BackupFile } | { ok: false; error: string } {
  const limitError = checkJsonLimits(text)
  if (limitError) return { ok: false, error: limitError }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, error: invalidJson }
  }
  try {
    return { ok: true, backup: normalizeBackup(value) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'The backup is invalid.' }
  }
}

export function previewBackup(backup: BackupFile, existing?: BackupData): BackupPreview {
  const { data, exportedAt } = backup
  let conflicts = 0
  if (existing) {
    for (const store of recordStores) {
      const existingIds = new Set(existing[store].map(({ id }) => id))
      conflicts += data[store].filter(({ id }) => existingIds.has(id)).length
    }
    if (data.preferences && existing.preferences?.id === data.preferences.id) conflicts++
  }
  return {
    exercises: data.exercises.length,
    workouts: data.workouts.length,
    completedWorkouts: data.workouts.filter((workout) => workout.completedAt !== undefined).length,
    sets: data.sets.length,
    templates: data.templates.length,
    exportedAt,
    conflicts,
  }
}

function localDateLabel(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function csvCell(value: string | number | undefined): string {
  if (typeof value === 'number') return String(value)
  if (value === undefined) return ''
  const dangerous = /^[\t\r]|^[\s\p{White_Space}\p{Cc}\p{Cf}]*[=+@-]/u.test(value)
  const safe = dangerous ? `'${value}` : value
  return /[,"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

function groupById<T>(records: T[], foreignKey: (record: T) => string): Map<string, T[]> {
  const grouped = new Map<string, T[]>()
  for (const record of records) {
    const key = foreignKey(record)
    const group = grouped.get(key)
    if (group) group.push(record)
    else grouped.set(key, [record])
  }
  return grouped
}

export function buildWorkoutCsv(data: BackupData, unit: LoadUnit): string {
  const rows = [
    `Workout date,Workout name,Started at,Completed at,Exercise,Set,Reps,Duration (sec),Load adjustment (${unit}),Rest after (sec),Set notes,Workout notes`,
  ]
  const entries = groupById(data.workoutExercises, (entry) => entry.workoutId)
  const sets = groupById(data.sets, (set) => set.workoutExerciseId)
  const order = (a: { order: number }, b: { order: number }) => a.order - b.order
  const workouts = data.workouts.filter((workout) => workout.completedAt !== undefined)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
  for (const workout of workouts) {
    const date = localDateLabel(new Date(workout.startedAt))
    for (const entry of (entries.get(workout.id) ?? []).sort(order)) {
      for (const set of (sets.get(entry.id) ?? []).sort(order)) {
        if (set.completedAt === undefined) continue
        const load = set.loadAdjustmentKg === undefined ? undefined : Number(fromKilograms(set.loadAdjustmentKg, unit).toFixed(2))
        rows.push([
          date, workout.name, workout.startedAt, workout.completedAt, entry.exerciseNameSnapshot,
          set.order + 1, set.reps, set.durationSeconds, load, set.restSecondsAfter, set.notes, workout.notes,
        ].map(csvCell).join(','))
      }
    }
  }
  return rows.join('\r\n')
}

export function backupFileName(date: Date, ext: 'json' | 'csv'): string {
  const kind = ext === 'json' ? 'backup' : 'workouts'
  return `strong-at-home-${kind}-${localDateLabel(date)}.${ext}`
}
