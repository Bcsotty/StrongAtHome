import { describe, expect, it } from 'vitest'
import type { BackupFile, SetEntry, Workout } from '../domain/types'
import { BACKUP_TEXT_LIMITS, backupFileName, buildWorkoutCsv, parseBackup, previewBackup, serializeBackup } from './backup'

const timestamp = '2026-11-29T12:00:00.000Z'
const timestamps = { createdAt: timestamp, updatedAt: timestamp }
const workout: Workout = { ...timestamps, id: 'workout', startedAt: timestamp, completedAt: timestamp }
const set: SetEntry = { ...timestamps, id: 'set', workoutExerciseId: 'entry', order: 0, reps: 8, loadAdjustmentKg: -1, completedAt: timestamp }
const backup: BackupFile = {
  app: 'strong-at-home', formatVersion: 3, exportedAt: timestamp,
  data: {
    templateFolders: [],
    exercises: [{ ...timestamps, id: 'exercise', name: 'Pull-up', measurementMode: 'reps-load', archived: false }],
    workouts: [workout, { ...workout, id: 'active', completedAt: undefined }],
    workoutExercises: [{ id: 'entry', workoutId: 'workout', exerciseId: 'exercise', order: 0, exerciseNameSnapshot: 'Pull-up', measurementModeSnapshot: 'reps-load' }],
    sets: [set],
    templates: [{ ...timestamps, id: 'template', name: 'Circuit', exercises: [] }],
    preferences: { id: 'app', loadUnit: 'lb' },
  },
}

const parseData = (data: unknown) => parseBackup(JSON.stringify({ ...backup, data }))

describe('backup JSON', () => {
  it('round-trips a pretty-printed backup', () => {
    const text = serializeBackup(backup)
    expect(text).toContain('\n  "app": "strong-at-home"')
    expect(parseBackup(text)).toEqual({ ok: true, backup: JSON.parse(text) })
  })

  it.each([1, 2] as const)('backfills missing completion timestamps from creation in v%s', (formatVersion) => {
    const legacySet = { ...set, completedAt: undefined }
    const markedSet = { ...set, id: 'marked', completedAt: '2026-11-29T12:01:00.000Z' }
    const parsed = parseBackup(JSON.stringify({ ...backup, formatVersion, data: { ...backup.data, sets: [legacySet, markedSet] } }))
    expect(parsed).toMatchObject({ ok: true, backup: { data: { sets: [{ ...legacySet, completedAt: set.createdAt }, markedSet] } } })
  })

  it.each([1, 2, 3])('enforces the set timestamp text limit in v%s', (formatVersion) => {
    const completedAt = timestamp.padEnd(BACKUP_TEXT_LIMITS.timestamp + 1, ' ')
    const data = { ...backup.data, sets: [{ ...set, completedAt }] }
    expect(parseBackup(JSON.stringify({ ...backup, formatVersion, data }))).toEqual({
      ok: false, error: expect.stringMatching(new RegExp(`sets.*completedAt.*at most ${BACKUP_TEXT_LIMITS.timestamp} characters`, 'i')),
    })
  })

  it.each([
    ['bad JSON', '{oops', /JSON/i],
    ['oversized text', ' '.repeat(20 * 1024 * 1024 + 1), /large|size/i],
    ['wrong app', JSON.stringify({ ...backup, app: 'other' }), /strong-at-home/i],
    ['unsupported version', JSON.stringify({ ...backup, formatVersion: 4 }), /version/i],
    ['version 2 without folders', JSON.stringify({ ...backup, formatVersion: 2, data: { ...backup.data, templateFolders: undefined } }), /templateFolders.*array/i],
  ])('rejects %s', (_label, text, error) => {
    expect(parseBackup(text)).toEqual({ ok: false, error: expect.stringMatching(error) })
  })

  it('enforces folder record limits and validates folder fields in v2', () => {
    const folder = { ...timestamps, id: 'folder', name: 'Strength', order: 0 }
    const parseFolders = (templateFolders: unknown) =>
      parseBackup(JSON.stringify({ ...backup, formatVersion: 2, data: { ...backup.data, templateFolders } }))
    expect(parseFolders([folder]).ok).toBe(true)
    expect(parseFolders(Array.from({ length: 1001 }, () => null)))
      .toEqual({ ok: false, error: expect.stringMatching(/templateFolders.*at most 1000 records/i) })
    expect(parseFolders([folder, folder]))
      .toEqual({ ok: false, error: expect.stringMatching(/templateFolders.*duplicate record id/i) })
    expect(parseFolders([{ ...folder, order: -1 }]))
      .toEqual({ ok: false, error: expect.stringMatching(/folder order/i) })
    expect(parseFolders([{ ...folder, name: 'x'.repeat(61) }]))
      .toEqual({ ok: false, error: expect.stringMatching(/folder name.*60/i) })
  })

  it('enforces the 20 MiB UTF-8 limit at the boundary for multibyte text', () => {
    const prefix = JSON.stringify(backup).slice(0, -1) + ',"extra":'
    const value = '"é😀"}'
    // The two Unicode characters use six UTF-8 bytes but only three UTF-16 code units.
    const text = prefix + ' '.repeat(20 * 1024 * 1024 - prefix.length - 9) + value
    expect(parseBackup(text).ok).toBe(true)
    const oversized = parseBackup(text + ' ')
    expect(oversized.ok).toBe(false)
    if (!oversized.ok) expect(oversized.error).toMatch(/large|size/i)
  })

  it('limits nesting before JSON parsing, ignoring brackets and escaped quotes in strings', () => {
    const text = JSON.stringify({ ...backup, extra: '"\\' + '[{'.repeat(10) })
    expect(parseBackup(text)).toMatchObject({ ok: true })
    const nested = '['.repeat(7) + '0' + ']'.repeat(7)
    expect(parseBackup(`${text.slice(0, -1)},"nested":${nested}}`)).toMatchObject({ ok: true })
    const tooDeep = `${text.slice(0, -1)},"nested":[${nested}]`
    for (const suffix of ['}', '']) {
      expect(parseBackup(tooDeep + suffix))
        .toEqual({ ok: false, error: expect.stringMatching(/nesting.*8/i) })
    }
  })

  it.each([
    ['exercises', 5_000], ['workouts', 20_000], ['workoutExercises', 200_000],
    ['sets', 1_000_000], ['templates', 1_000],
  ])('checks the %s record limit before visiting elements', (store, limit) => {
    expect(parseData({ ...backup.data, [store]: Array.from({ length: limit + 1 }, () => null) }))
      .toEqual({ ok: false, error: expect.stringMatching(new RegExp(`data\\.${store}.*at most.*records`, 'i')) })
  })

  it('limits template exercises before visiting their elements', () => {
    const exercises = Array.from({ length: 51 }, () => null)
    expect(parseData({ ...backup.data, templates: [{ ...backup.data.templates[0], exercises }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/templates.*exercises.*at most 50/i) })
  })

  it('limits target sets in a template exercise before visiting their elements', () => {
    const entry = { ...backup.data.workoutExercises[0], targetSets: Array.from({ length: 51 }, () => null) }
    expect(parseData({ ...backup.data, templates: [{ ...backup.data.templates[0], exercises: [entry] }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/targetSets.*at most 50/i) })
  })

  it('retains the separate legacy workout snapshot target set limit', () => {
    const entry = { ...backup.data.workoutExercises[0], targetSets: Array.from({ length: 1_001 }, () => null) }
    expect(parseData({ ...backup.data, workoutExercises: [entry] }))
      .toEqual({ ok: false, error: expect.stringMatching(/targetSets.*at most 1000 records/i) })
  })

  it('caps target sets across templates while accepting exactly the total limit', () => {
    const template = backup.data.templates[0]
    const exercises = Array.from({ length: 50 }, (_, order) => ({
      ...backup.data.workoutExercises[0], id: `entry-${order}`, exerciseId: `exercise-${order}`, order,
      targetSets: Array.from({ length: 50 }, () => ({ reps: 1 })),
    }))
    const templates = Array.from({ length: 8 }, (_, index) => ({ ...template, id: `template-${index}`, exercises }))
    expect(parseData({ ...backup.data, templates }).ok).toBe(true)
    expect(parseData({ ...backup.data, templates: [
      ...templates, { ...template, exercises: [{ ...exercises[0], targetSets: [{ reps: 1 }] }] },
    ] })).toEqual({ ok: false, error: expect.stringMatching(/total.*target sets.*20.?000/i) })
  })

  it('rejects repeated catalog exercises even when their template entry IDs differ', () => {
    const { id, exerciseId, exerciseNameSnapshot, measurementModeSnapshot } = backup.data.workoutExercises[0]
    const entry = { id, exerciseId, exerciseNameSnapshot, measurementModeSnapshot, order: 0, targetSets: [{ reps: 1 }] }
    const templates = [{ ...backup.data.templates[0], exercises: [entry, { ...entry, id: 'different-entry', order: 1 }] }]
    expect(parseData({ ...backup.data, templates }))
      .toEqual({ ok: false, error: expect.stringMatching(/duplicate exercises are not allowed in a template/i) })
  })

  it('limits names, notes, and IDs while accepting the exact limits', () => {
    const record = { ...backup.data.exercises[0], id: 'i'.repeat(100), name: 'n'.repeat(200), notes: 'n'.repeat(5_000) }
    expect(parseData({ ...backup.data, exercises: [record] })).toMatchObject({ ok: true })
    for (const field of ['id', 'name', 'notes'] as const) {
      expect(parseData({ ...backup.data, exercises: [{ ...record, [field]: record[field] + 'x' }] }))
        .toEqual({ ok: false, error: expect.stringMatching(new RegExp(`${field}.*at most.*characters`, 'i')) })
    }
  })

  it.each(['__proto__', 'constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf'])('rejects the reserved ID %s in records and references', (id) => {
    expect(parseData({ ...backup.data, exercises: [{ ...backup.data.exercises[0], id }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/exercises.*id.*reserved/i) })
    expect(parseData({ ...backup.data, sets: [{ ...set, workoutExerciseId: id }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/workoutExerciseId.*reserved/i) })
    expect(parseData({ ...backup.data, preferences: { ...backup.data.preferences, starterExerciseIds: [id] } }))
      .toEqual({ ok: false, error: expect.stringMatching(/starterExerciseIds.*reserved/i) })
  })

  it.each(['__proto__', 'constructor', 'prototype'])('rejects the key %s even in unrecognized nested fields', (key) => {
    expect(parseData({ ...backup.data, extra: [{ [key]: {} }] }))
      .toEqual({ ok: false, error: expect.stringContaining(key) })
  })

  it.each([
    ['missing arrays', { ...backup.data, sets: undefined }, /sets.*array/i],
    ['non-object records', { ...backup.data, exercises: [null] }, /exercises.*object/i],
    ['wrong field types', { ...backup.data, workouts: [{ ...workout, startedAt: 0 }] }, /startedAt/i],
    ['invalid sets', { ...backup.data, sets: [{ ...set, reps: 0 }] }, /rep count/i],
    ['bad set timestamps', { ...backup.data, sets: [{ ...set, updatedAt: 'yesterday' }] }, /updatedAt/i],
    ['sets inconsistent with the snapshot', { ...backup.data, sets: [{ ...set, durationSeconds: 10 }] }, /does not use duration/i],
    ['malformed workout targets', { ...backup.data, workoutExercises: [{ ...backup.data.workoutExercises[0], targetSets: [null] }] }, /targetSets.*object/i],
    ['malformed template exercises', { ...backup.data, templates: [{ ...backup.data.templates[0], exercises: [null] }] }, /exercises.*object/i],
    ['invalid preferences', { ...backup.data, preferences: { id: 'app', loadUnit: 'oz' } }, /loadUnit/i],
  ])('rejects %s', (_label, data, error) => {
    expect(parseData(data)).toEqual({ ok: false, error: expect.stringMatching(error) })
  })

  it.each([
    ['reps', 10_001, /reps/i], ['durationSeconds', 86_401, /duration/i],
    ['loadAdjustmentKg', -2_001, /load/i], ['restSecondsAfter', 86_401, /rest/i],
  ] as const)('rejects out-of-range %s in backup targets', (field, value, message) => {
    const entry = { ...backup.data.workoutExercises[0], targetSets: [{ [field]: value }] }
    expect(parseData({ ...backup.data, workoutExercises: [entry] }))
      .toEqual({ ok: false, error: expect.stringMatching(message) })
    expect(parseData({ ...backup.data, templates: [{ ...backup.data.templates[0], exercises: [entry] }] }))
      .toEqual({ ok: false, error: expect.stringMatching(message) })
  })

  it('bounds order and default rest in backups', () => {
    const entry = { ...backup.data.workoutExercises[0], order: 100_000, defaultRestSeconds: 86_400 }
    const preferences = { ...backup.data.preferences!, defaultRestSeconds: 86_400 }
    expect(parseData({ ...backup.data, workoutExercises: [entry], preferences })).toMatchObject({ ok: true })
    expect(parseData({ ...backup.data, workoutExercises: [{ ...entry, order: 100_001 }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/order/i) })
    expect(parseData({ ...backup.data, workoutExercises: [{ ...entry, defaultRestSeconds: 86_401 }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/default rest|defaultRestSeconds/i) })
    expect(parseData({ ...backup.data, preferences: { ...preferences, defaultRestSeconds: 86_401 } }))
      .toEqual({ ok: false, error: expect.stringMatching(/defaultRestSeconds/i) })
  })

  it('rejects unsafe integer reps in backup sets', () => {
    expect(parseData({ ...backup.data, sets: [{ ...set, reps: Number.MAX_SAFE_INTEGER + 1 }] }))
      .toEqual({ ok: false, error: expect.stringMatching(/rep count/i) })
  })

  it('allows a structurally valid set to reference a workout exercise that will be resolved at import', () => {
    expect(parseData({ ...backup.data, workoutExercises: [] })).toMatchObject({ ok: true })
  })

  it('counts conflicts by incoming record ID within each store, including preferences', () => {
    const existing = { ...backup.data, exercises: [], workouts: [workout], sets: [], templates: [] }
    expect(previewBackup(backup, existing)).toEqual({
      exercises: 1, workouts: 2, completedWorkouts: 1, sets: 1, templates: 1, exportedAt: timestamp, conflicts: 3,
    })
    expect(previewBackup(backup).conflicts).toBe(0)
  })
})

describe('workout CSV', () => {
  it('quotes text and protects it from formulas without escaping signed numeric loads', () => {
    const startedAt = new Date(2026, 10, 29, 12).toISOString()
    const completedAt = new Date(2026, 10, 29, 13).toISOString()
    const data = {
      ...backup.data,
      workouts: [{ ...workout, startedAt, completedAt, name: '=SUM(1,2)', notes: '@end\r\nNext line' }],
      workoutExercises: [{ ...backup.data.workoutExercises[0], exerciseNameSnapshot: 'Pull-up, "assisted"' }],
      sets: [{ ...set, notes: '\tStart here', restSecondsAfter: 0 }],
    }
    expect(buildWorkoutCsv(data, 'lb').split('\r\n', 1)[0]).toBe('Workout date,Workout name,Started at,Completed at,Exercise,Set,Reps,Duration (sec),Load adjustment (lb),Rest after (sec),Set notes,Workout notes')
    expect(buildWorkoutCsv(data, 'lb')).toContain(`\r\n2026-11-29,"'=SUM(1,2)",${startedAt},${completedAt},"Pull-up, ""assisted""",1,8,,-2.2,0,'\tStart here,"'@end\r\nNext line"`)
  })

  it('prefixes risky text after leading whitespace and controls without changing numeric cells', () => {
    const data = {
      ...backup.data,
      workouts: [{ ...workout, name: '  =marker', notes: '\rplain note' }],
      workoutExercises: [{ ...backup.data.workoutExercises[0], exerciseNameSnapshot: '\u00a0\u000b+marker' }],
      sets: [{ ...set, reps: -8, durationSeconds: -3, notes: '\u200b @marker' }],
    }
    const csv = buildWorkoutCsv(data, 'kg')
    expect(csv).toContain(`,'  =marker,${timestamp},${timestamp},'\u00a0\u000b+marker,1,-8,-3,-1,,'\u200b @marker,"'\rplain note"`)
  })

  it('orders logged rows by workout date, exercise, and set order, excluding planned rows and the active workout', () => {
    const older = { ...workout, id: 'older', name: 'Earlier', startedAt: '2026-11-28T12:00:00.000Z' }
    const data = {
      ...backup.data,
      workouts: [workout, older, ...backup.data.workouts.slice(1)],
      workoutExercises: [
        { ...backup.data.workoutExercises[0], order: 1 },
        { ...backup.data.workoutExercises[0], id: 'first', exerciseNameSnapshot: 'First', order: 0 },
        { ...backup.data.workoutExercises[0], id: 'older-entry', workoutId: 'older', exerciseNameSnapshot: 'Earlier' },
        { ...backup.data.workoutExercises[0], id: 'active-entry', workoutId: 'active', exerciseNameSnapshot: 'Active' },
      ],
      sets: [
        { ...set, id: 'second', order: 1 }, set,
        { ...set, id: 'first', workoutExerciseId: 'first', loadAdjustmentKg: undefined },
        { ...set, id: 'older-set', workoutExerciseId: 'older-entry', loadAdjustmentKg: 0 },
        { ...set, id: 'active-set', workoutExerciseId: 'active-entry' },
        { ...set, id: 'planned-set', order: 2, completedAt: undefined },
      ],
    }
    const rows = buildWorkoutCsv(data, 'kg').trimEnd().split('\r\n').slice(1).map((line) => line.split(',').slice(4, 9))
    expect(rows).toEqual([
      ['Earlier', '1', '8', '', '0'], ['First', '1', '8', '', ''], ['Pull-up', '1', '8', '', '-1'], ['Pull-up', '2', '8', '', '-1'],
    ])
  })

  it('uses a local calendar date in filenames', () => {
    const date = new Date(2026, 10, 29, 23, 30)
    expect(backupFileName(date, 'json')).toBe('strong-at-home-backup-2026-11-29.json')
    expect(backupFileName(date, 'csv')).toBe('strong-at-home-workouts-2026-11-29.csv')
  })
})
