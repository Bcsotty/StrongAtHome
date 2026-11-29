import { describe, expect, it } from 'vitest'
import type { BackupFile, SetEntry, Workout } from '../domain/types'
import { backupFileName, buildWorkoutCsv, parseBackup, previewBackup, serializeBackup } from './backup'

const timestamp = '2026-11-29T12:00:00.000Z'
const timestamps = { createdAt: timestamp, updatedAt: timestamp }
const workout: Workout = { ...timestamps, id: 'workout', startedAt: timestamp, completedAt: timestamp }
const set: SetEntry = { ...timestamps, id: 'set', workoutExerciseId: 'entry', order: 0, reps: 8, loadAdjustmentKg: -1 }
const backup: BackupFile = {
  app: 'strong-at-home', formatVersion: 1, exportedAt: timestamp,
  data: {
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

  it.each([
    ['bad JSON', '{oops', /JSON/i],
    ['oversized text', ' '.repeat(20 * 1024 * 1024 + 1), /large|size/i],
    ['wrong app', JSON.stringify({ ...backup, app: 'other' }), /strong-at-home/i],
    ['unsupported version', JSON.stringify({ ...backup, formatVersion: 2 }), /version/i],
  ])('rejects %s', (_label, text, error) => {
    expect(parseBackup(text)).toEqual({ ok: false, error: expect.stringMatching(error) })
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

  it('orders rows by workout date, exercise, and set order, excluding the active workout', () => {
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
