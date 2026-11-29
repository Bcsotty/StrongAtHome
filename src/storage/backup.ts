import type {
  AppPreferences,
  BackupData,
  BackupFile,
  BackupPreview,
  Exercise,
  LoadUnit,
  SetEntry,
  TemplateSetTarget,
  Workout,
  WorkoutExercise,
  WorkoutTemplate,
  WorkoutTemplateExercise,
} from '../domain/types'
import { fromKilograms } from '../domain/units'
import { validateExercise, validateSetEntry, validateWorkout, validateWorkoutExercise, validateWorkoutTemplate } from '../domain/validation'

const maxBackupLength = 20 * 1024 * 1024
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

function checkKeys(value: unknown): void {
  const pending = [value]
  const seen = new WeakSet<object>()
  while (pending.length) {
    const item = pending.pop()
    if (item === null || typeof item !== 'object' || seen.has(item)) continue
    seen.add(item)
    for (const key of Object.keys(item)) {
      if (forbiddenKeys.has(key)) throw new Error(`Backup contains the forbidden key "${key}".`)
      pending.push((item as Record<string, unknown>)[key])
    }
  }
}

function arrayOf(check: Check): Check {
  return (value, path) => {
    if (!Array.isArray(value)) fail(path, 'Expected an array.')
    for (let index = 0; index < value.length; index++) check(value[index], `${path}[${index + 1}]`)
  }
}

function optional(check: Check): Check {
  return (value, path) => { if (value !== undefined) check(value, path) }
}

const text: Check = (value, path) => { if (typeof value !== 'string') fail(path, 'Expected text.') }
const nonEmpty: Check = (value, path) => {
  if (typeof value !== 'string' || !value.trim()) fail(path, 'Expected non-empty text.')
}
const timestamp: Check = (value, path) => {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) fail(path, 'Expected a valid date.')
}
const wholeNumber: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) fail(path, 'Expected a non-negative whole number.')
}
const targetAmount: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) fail(path, 'Expected a positive whole number.')
}
const finite: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'Expected a finite number.')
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
  id: nonEmpty,
  exerciseId: nonEmpty,
  order: wholeNumber,
  exerciseNameSnapshot: nonEmpty,
  measurementModeSnapshot: oneOf('reps', 'time', 'reps-load', 'time-load'),
  defaultRestSeconds: optional(wholeNumber),
}
const setTargets = arrayOf((value, path) => {
  checkRecord<TemplateSetTarget>(value, path, {
    reps: optional(targetAmount), durationSeconds: optional(targetAmount),
    loadAdjustmentKg: optional(finite), restSecondsAfter: optional(wholeNumber),
  })
})

const checkExercises = arrayOf((value, path) => {
  const record = checkRecord<Exercise>(value, path, {
    ...timestamps, id: nonEmpty, name: nonEmpty, archived: boolean,
    notes: optional(text), category: optional(text), equipment: optional(oneOf('Dumbell', 'Barbell', 'Bodyweight')),
    measurementMode: exerciseSnapshot.measurementModeSnapshot,
  })
  validateIssues(path, validateExercise(record))
})

const checkWorkouts = arrayOf((value, path) => {
  const record = checkRecord<Workout>(value, path, {
    ...timestamps, id: nonEmpty, startedAt: timestamp, completedAt: optional(timestamp),
    name: optional(text), notes: optional(text),
  })
  validateIssues(path, validateWorkout(record))
})

const checkTemplates = arrayOf((value, path) => {
  const record = checkRecord<WorkoutTemplate>(value, path, {
    ...timestamps, id: nonEmpty, name: nonEmpty,
    exercises: arrayOf((entry, entryPath) => {
      checkRecord<WorkoutTemplateExercise>(entry, entryPath, { ...exerciseSnapshot, targetSets: setTargets })
    }),
  })
  validateIssues(path, validateWorkoutTemplate(record))
})

const checkPreferences = optional((value, path) => {
  checkRecord<AppPreferences>(value, path, {
    id: oneOf('app'), loadUnit: oneOf('kg', 'lb'), theme: optional(oneOf('light', 'dark')),
    defaultRestSeconds: optional(wholeNumber), starterExerciseIds: optional(arrayOf(nonEmpty)),
  })
})

const recordStores = ['exercises', 'workouts', 'workoutExercises', 'sets', 'templates'] as const

/** Validates backup records. The repository checks links against the final, possibly merged dataset. */
export function assertValidBackup(value: unknown): asserts value is BackupFile {
  checkKeys(value)
  checkObject(value, 'Backup')
  if (value.app !== 'strong-at-home') fail('Backup', 'This is not a strong-at-home backup.')
  if (value.formatVersion !== 1) fail('Backup', 'Unsupported format version. Expected version 1.')
  timestamp(value.exportedAt, 'exportedAt')
  const entries = new Map<string, WorkoutExercise>()
  const data = checkRecord<BackupData>(value.data, 'data', {
    exercises: checkExercises,
    workouts: checkWorkouts,
    workoutExercises: arrayOf((entry, path) => {
      const record = checkRecord<WorkoutExercise>(entry, path, {
        ...exerciseSnapshot, workoutId: nonEmpty, notes: optional(text), targetSets: optional(setTargets),
      })
      validateIssues(path, validateWorkoutExercise(record))
      entries.set(record.id, record)
    }),
    sets: arrayOf((set, path) => {
      const record = checkRecord<SetEntry>(set, path, {
        ...timestamps, id: nonEmpty, workoutExerciseId: nonEmpty, order: wholeNumber,
        reps: optional(finite), durationSeconds: optional(finite), loadAdjustmentKg: optional(finite),
        restSecondsAfter: optional(wholeNumber), notes: optional(text),
      })
      // A partial merge backup may refer to a snapshot that only exists in the destination.
      const mode = entries.get(record.workoutExerciseId)?.measurementModeSnapshot
        ?? (record.durationSeconds !== undefined
          ? (record.loadAdjustmentKg === undefined ? 'time' : 'time-load')
          : (record.loadAdjustmentKg === undefined ? 'reps' : 'reps-load'))
      validateIssues(path, validateSetEntry(record, mode))
    }),
    templates: checkTemplates,
    preferences: checkPreferences,
  })
  for (const store of recordStores) {
    const ids = new Set<string>()
    for (const { id } of data[store]) {
      if (ids.has(id)) fail(`data.${store}`, `Duplicate record ID "${id}".`)
      ids.add(id)
    }
  }
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2)
}

export function parseBackup(text: string): { ok: true; backup: BackupFile } | { ok: false; error: string } {
  if (text.length > maxBackupLength) return { ok: false, error: 'The backup is too large to import (20 MB limit).' }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' }
  }
  try {
    assertValidBackup(value)
    return { ok: true, backup: value }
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
  const safe = ['=', '+', '-', '@', '\t', '\r'].includes(value[0]) ? `'${value}` : value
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
