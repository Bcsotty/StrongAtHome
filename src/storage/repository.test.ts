import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BackupData, BackupFile, Exercise, Workout } from '../domain/types'
import { parseBackup, serializeBackup } from './backup'
import { closeWorkoutDatabase, openWorkoutDatabase } from './database'
import { WorkoutRepository } from './repository'

const databaseNames: string[] = []
let databaseName: string
let repository: WorkoutRepository
const timestamp = '2026-10-26T12:00:00.000Z'

const exercise: Exercise = {
  id: 'exercise-1',
  name: 'Assisted pull-up',
  measurementMode: 'reps-load',
  archived: false,
  createdAt: timestamp,
  updatedAt: timestamp,
}

const workout: Workout = {
  id: 'workout-1',
  name: 'Test session',
  startedAt: timestamp,
  createdAt: timestamp,
  updatedAt: timestamp,
}

function newDatabaseName(): string {
  const name = `repository-test-${crypto.randomUUID()}`
  databaseNames.push(name)
  return name
}

function makeBackup(data: Partial<BackupData> = {}): BackupFile {
  return {
    app: 'strong-at-home', formatVersion: 2, exportedAt: timestamp,
    data: { exercises: [], workouts: [], workoutExercises: [], sets: [], templates: [], templateFolders: [], ...data },
  }
}

function fullTemplateBudget() {
  const exercises = Array.from({ length: 50 }, (_, order) => ({
    id: `entry-${order}`, exerciseId: `exercise-${order}`, order, exerciseNameSnapshot: exercise.name,
    measurementModeSnapshot: exercise.measurementMode, targetSets: Array.from({ length: 50 }, () => ({ reps: 1 })),
  }))
  return Array.from({ length: 8 }, (_, index) => ({
    id: `template-${index}`, name: 'Strength', createdAt: timestamp, updatedAt: timestamp, exercises,
  }))
}

beforeEach(() => {
  databaseName = newDatabaseName()
  repository = new WorkoutRepository(databaseName)
})

afterEach(async () => {
  for (const name of databaseNames.splice(0)) {
    await closeWorkoutDatabase(name)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
  }
})

describe('WorkoutRepository', () => {
  it('enforces the total target-set limit against the final merged templates', async () => {
    const templates = fullTemplateBudget()
    await repository.importBackup(makeBackup({ templates }), 'replace')
    const last = templates.at(-1)!
    const extra = { ...last, id: 'extra', exercises: [{ ...last.exercises[0], targetSets: [{ reps: 1 }] }] }
    await expect(repository.importBackup(makeBackup({ templates: [extra] }), 'merge')).rejects.toThrow(/total.*target sets.*20.?000/i)
    expect(await repository.getTemplate(extra.id)).toBeUndefined()
    expect(await repository.getTemplate(last.id)).toEqual(last)

    await repository.importBackup(makeBackup({ templates: [{ ...last, exercises: [] }, extra] }), 'merge')
    expect(await repository.getTemplate(extra.id)).toEqual(extra)
    expect(await repository.getTemplate(last.id)).toMatchObject({ exercises: [] })
  })

  it('enforces the total target-set limit on template creation and updates', async () => {
    const templates = fullTemplateBudget()
    const last = templates.at(-1)!
    const empty = { ...last, id: 'empty', exercises: [] }
    await repository.importBackup(makeBackup({ templates: [...templates, empty], exercises: [exercise] }), 'replace')
    const edit = { name: 'One more', exercises: [{ exerciseId: exercise.id, targetSets: [{ reps: 1 }] }] }
    await expect(repository.createTemplate(edit)).rejects.toThrow(/total.*target sets.*20.?000/i)
    await expect(repository.updateTemplate(empty.id, edit)).rejects.toThrow(/total.*target sets.*20.?000/i)
    await expect(repository.saveTemplate({ ...empty, exercises: [last.exercises[0]] })).rejects.toThrow(/total.*target sets.*20.?000/i)
    expect(await repository.getTemplate(empty.id)).toEqual(empty)
    expect(await repository.updateTemplate(last.id, edit)).toMatchObject({ id: last.id, name: edit.name })
  })

  it('appends after the highest workout order when concurrent callers submit the same order', async () => {
    await repository.saveWorkout(workout)
    const catalog = ['first', 'second', 'third'].map((id) => ({ ...exercise, id }))
    await Promise.all(catalog.map((record) => repository.saveExercise(record)))
    await repository.saveWorkoutExercise({
      id: 'existing', workoutId: workout.id, exerciseId: 'first', order: 9,
      exerciseNameSnapshot: exercise.name, measurementModeSnapshot: exercise.measurementMode,
    })
    await Promise.all(catalog.slice(1).map(({ id }) => repository.addExerciseToWorkout({
      workoutId: workout.id, exerciseId: id, order: 9,
    })))
    expect((await repository.listWorkoutExercises(workout.id)).map(({ order }) => order)).toEqual([9, 10, 11])
  })

  it.each([80, 81, 200])('round-trips an imported %i-character template after duplication', async (length) => {
    const [template] = fullTemplateBudget()
    const name = 'X'.repeat(length)
    const incoming = makeBackup({ templates: [{ ...template, name, exercises: [template.exercises[0]] }] })
    const parsed = parseBackup(serializeBackup(incoming))
    expect(parsed).toMatchObject({ ok: true })
    if (!parsed.ok) throw new Error(parsed.error)
    await repository.importBackup(parsed.backup, 'replace')
    expect((await repository.getTemplate(template.id))?.name).toBe(name.slice(0, 80))
    const copy = await repository.duplicateTemplate(template.id)
    expect(copy.name).toBe(`${name.slice(0, 73)} (copy)`)

    const exported = parseBackup(serializeBackup(await repository.exportBackup()))
    expect(exported).toMatchObject({ ok: true })
    if (!exported.ok) throw new Error(exported.error)
    const restored = new WorkoutRepository(newDatabaseName())
    await restored.importBackup(exported.backup, 'replace')
    expect(await restored.getTemplate(copy.id)).toEqual(copy)
    expect(await restored.getTemplate(template.id)).toEqual(await repository.getTemplate(template.id))
  })

  it('rejects duplicate catalog exercises on direct import without replacing stored data', async () => {
    const [template] = fullTemplateBudget()
    const entry = template.exercises[0]
    const duplicate = { ...template, exercises: [entry, { ...entry, id: 'different-entry', order: 1 }] }
    await repository.importBackup(makeBackup({ templates: [template] }), 'replace')
    await expect(repository.importBackup(makeBackup({ templates: [duplicate] }), 'replace'))
      .rejects.toThrow(/duplicate exercises are not allowed in a template/i)
    expect(await repository.getTemplate(template.id)).toEqual(template)
  })

  it('does not duplicate a template when its copy would exceed the total target-set limit', async () => {
    const templates = fullTemplateBudget()
    await repository.importBackup(makeBackup({ templates }), 'replace')
    await expect(repository.duplicateTemplate(templates[0].id)).rejects.toThrow(/total.*target sets.*20.?000/i)
    expect(await repository.listTemplates()).toHaveLength(templates.length)
  })

  it('persists exercises and workout records across database connections', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    await closeWorkoutDatabase(databaseName)

    expect(await repository.getExercise(exercise.id)).toEqual(exercise)
    expect(await repository.getWorkout(workout.id)).toEqual(workout)
  })

  it('snapshots exercise details and persists ordered signed-load sets', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })

    await repository.saveExercise({ ...exercise, name: 'Renamed pull-up', measurementMode: 'reps', updatedAt: timestamp })
    const entry = await repository.saveSet({
      workoutExerciseId: workoutExercise.id,
      order: 0,
      reps: 6,
      loadAdjustmentKg: -9.0718474,
    })

    expect(workoutExercise.exerciseNameSnapshot).toBe('Assisted pull-up')
    expect(workoutExercise.measurementModeSnapshot).toBe('reps-load')
    expect(await repository.listSets(workoutExercise.id)).toEqual([entry])
    await expect(repository.deleteExercise(exercise.id)).rejects.toThrow(/archive it instead/i)
  })

  it('rejects invalid sets using the recorded measurement mode', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })

    await expect(repository.saveSet({
      workoutExerciseId: workoutExercise.id,
      order: 0,
      durationSeconds: 30,
    })).rejects.toThrow(/rep count/i)
  })

  it('cascades workout deletion to child exercises and sets', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const workoutExercise = await repository.addExerciseToWorkout({
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
    })
    const set = await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 0, reps: 5 })

    await repository.deleteWorkout(workout.id)

    expect(await repository.getWorkout(workout.id)).toBeUndefined()
    expect(await repository.listWorkoutExercises(workout.id)).toEqual([])
    expect(await repository.listSets(workoutExercise.id)).toEqual([])
    expect(set.id).toBeTruthy()
  })

  it('logs a completed set by default with the same creation and completion timestamps', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const draft = { workoutExerciseId: entry.id, order: 0 }
    await expect(repository.saveSet(draft)).rejects.toThrow(/rep count/i)
    const set = await repository.saveSet({ ...draft, reps: 5 })
    expect(set.completedAt).toBe(set.createdAt)
    expect(await repository.listSets(entry.id)).toEqual([set])
  })

  it('keeps supplied set completion timestamps and allows an update to clear one', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5, completedAt: timestamp })
    expect(set.completedAt).toBe(timestamp)

    await repository.updateSet({ ...set, completedAt: '2026-10-26T12:01:00.000Z' })
    expect((await repository.listSets(entry.id))[0].completedAt).toBe('2026-10-26T12:01:00.000Z')
    await repository.updateSet({ ...set, completedAt: undefined, reps: undefined })
    expect(await repository.listSets(entry.id)).toMatchObject([{ id: set.id, completedAt: undefined, reps: undefined }])
  })

  it('deletes a set and renumbers only its siblings to 0..n-1 in one call', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    await repository.saveExercise({ ...exercise, id: 'exercise-2', name: 'Row' })
    const other = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: 'exercise-2', order: 1 })
    const [first, middle, last] = [
      await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 }),
      await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 6 }),
      await repository.saveSet({ workoutExerciseId: entry.id, order: 2, reps: 7 }),
    ]
    const untouched = await repository.saveSet({ workoutExerciseId: other.id, order: 4, reps: 9 })

    const remaining = await repository.deleteSetAndRenumber(middle.id)

    expect(remaining.map(({ id, order }) => [id, order])).toEqual([[first.id, 0], [last.id, 1]])
    expect(await repository.listSets(entry.id)).toEqual(remaining)
    expect(remaining[1].updatedAt >= last.updatedAt).toBe(true)
    expect(await repository.listSets(other.id)).toEqual([untouched])
  })

  it('leaves the data unchanged and throws when deleting a set that does not exist', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 2, reps: 6 })
    const before = await repository.listSets(entry.id)

    await expect(repository.deleteSetAndRenumber('missing-set')).rejects.toThrow('This set was removed. Reload the workout.')

    expect(await repository.listSets(entry.id)).toEqual(before)
  })

  it.each(['save', 'update'] as const)('does not leave a set behind when %s races with removing its exercise', async (operation) => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const draft = { workoutExerciseId: entry.id, order: 0, reps: 5 }
    const previous = operation === 'update' ? await repository.saveSet(draft) : undefined
    const write = previous ? repository.updateSet({ ...previous, reps: 6 }) : repository.saveSet(draft)

    await Promise.all([write, repository.removeWorkoutExercise(entry.id)])

    expect(await repository.listWorkoutExercises(workout.id)).toEqual([])
    expect(await repository.listSets(entry.id)).toEqual([])
  })

  it('does not leave a workout exercise behind when adding it races with deleting its workout', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)

    await Promise.all([
      repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 }),
      repository.deleteWorkout(workout.id),
    ])

    expect(await repository.getWorkout(workout.id)).toBeUndefined()
    expect(await repository.listWorkoutExercises(workout.id)).toEqual([])
  })

  it.each([3601, -1, 1.5, NaN, 90_000, Number.MAX_SAFE_INTEGER + 1])('rejects a default rest of %s seconds without changing preferences', async (seconds) => {
    await repository.saveDefaultRestSeconds(75)

    await expect(repository.saveDefaultRestSeconds(seconds)).rejects.toThrow('Default rest must be a whole number of seconds from 0 to 3600.')
    expect((await repository.getPreferences()).defaultRestSeconds).toBe(75)
  })

  it.each([0, 75, 3600])('saves a default rest of %s seconds and exports it in a parseable backup', async (seconds) => {
    await repository.saveDefaultRestSeconds(seconds)

    expect((await repository.getPreferences()).defaultRestSeconds).toBe(seconds)
    expect(parseBackup(serializeBackup(await repository.exportBackup()))).toMatchObject({
      ok: true,
      backup: { data: { preferences: { defaultRestSeconds: seconds } } },
    })
  })

  it('keeps exports parseable after an attempt to save a default rest above the backup limit', async () => {
    await repository.saveDefaultRestSeconds(75)
    await Promise.allSettled([repository.saveDefaultRestSeconds(90_000)])

    expect(parseBackup(serializeBackup(await repository.exportBackup()))).toMatchObject({
      ok: true,
      backup: { data: { preferences: { defaultRestSeconds: 75 } } },
    })
  })

  it.each(['replace', 'merge'] as const)('still parses legacy backups with a default rest of 86400 seconds and clamps it to 3600 on %s import', async (mode) => {
    const legacy = makeBackup({ preferences: { id: 'app', loadUnit: 'kg', defaultRestSeconds: 86_400 } })
    const parsed = parseBackup(serializeBackup(legacy))
    if (!parsed.ok) throw new Error(parsed.error)

    await repository.importBackup(parsed.backup, mode)

    expect((await repository.getPreferences()).defaultRestSeconds).toBe(3600)
    await expect(repository.saveDefaultRestSeconds(75)).resolves.toBeUndefined()
    await repository.saveDefaultRestSeconds(3600)
    expect(parseBackup(serializeBackup(await repository.exportBackup()))).toMatchObject({
      ok: true,
      backup: { data: { preferences: { loadUnit: 'kg', defaultRestSeconds: 3600 } } },
    })
  })

  it('keeps an in-range default rest unchanged on import', async () => {
    await repository.importBackup(makeBackup({ preferences: { id: 'app', loadUnit: 'kg', defaultRestSeconds: 120 } }), 'replace')

    expect((await repository.getPreferences()).defaultRestSeconds).toBe(120)
  })

  it('preserves saved preferences when seeding starter exercises', async () => {
    await repository.saveLoadUnit('lb')
    await repository.saveTheme('dark')
    await repository.saveDefaultRestSeconds(45)

    await repository.ensureStarterExercises()

    expect(await repository.getPreferences()).toMatchObject({
      id: 'app', loadUnit: 'lb', theme: 'dark', defaultRestSeconds: 45,
      starterExerciseIds: expect.arrayContaining(['starter-bodyweight-squat']),
    })
  })

  it('updates legacy starter categories while preserving user-edited categories', async () => {
    const oldStarter: Exercise = {
      id: 'starter-bodyweight-squat',
      name: 'Bodyweight squat',
      measurementMode: 'reps',
      category: 'Legs',
      equipment: 'Bodyweight',
      archived: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    const customizedStarter: Exercise = {
      ...oldStarter,
      id: 'starter-pull-up',
      name: 'Pull-up',
      category: 'Chest',
    }
    await repository.saveExercise(oldStarter)
    await repository.saveExercise(customizedStarter)

    await repository.ensureStarterExercises()

    expect((await repository.getExercise(oldStarter.id))?.category).toBe('Quads')
    expect((await repository.getExercise(customizedStarter.id))?.category).toBe('Chest')
    expect((await repository.getExercise(oldStarter.id))?.name).toBe('Bodyweight squat')
  })

  it('lists only completed summaries, newest completion first, with snapshot names and duration', async () => {
    const recent = { ...workout, id: 'recent', completedAt: '2026-10-26T12:02:00.900Z' }
    const earlier = { ...workout, id: 'earlier', startedAt: '2026-10-26T12:00:15.000Z', completedAt: '2026-10-26T12:01:00.000Z' }
    await repository.saveWorkout(workout)
    await repository.saveWorkout(earlier)
    await repository.saveWorkout({ ...recent, completedAt: undefined })
    await repository.saveExercise(exercise)
    await repository.saveExercise({ ...exercise, id: 'squat', name: 'Squat' })
    await repository.addExerciseToWorkout({ workoutId: recent.id, exerciseId: 'squat', order: 0 })
    const pullUp = await repository.addExerciseToWorkout({ workoutId: recent.id, exerciseId: exercise.id, order: 1 })
    await repository.saveSet({ workoutExerciseId: pullUp.id, order: 0, reps: 8 })
    await repository.saveWorkout(recent)
    await repository.saveExercise({ ...exercise, name: 'Renamed' })

    expect(await repository.listCompletedWorkoutSummaries()).toEqual([
      { workout: recent, exerciseNames: ['Squat', 'Assisted pull-up'], exerciseCount: 2, setCount: 1, durationSeconds: 120 },
      { workout: earlier, exerciseNames: [], exerciseCount: 0, setCount: 0, durationSeconds: 45 },
    ])
  })

  it('returns workout detail in exercise and set order', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    await repository.saveExercise({ ...exercise, id: 'other' })
    const earlier = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: 'other', order: 0 })
    const later = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 1 })
    const second = await repository.saveSet({ workoutExerciseId: earlier.id, order: 1, reps: 6 })
    const first = await repository.saveSet({ workoutExerciseId: earlier.id, order: 0, reps: 8 })

    expect(await repository.getWorkoutDetail(workout.id)).toEqual({
      workout,
      exercises: [{ entry: earlier, sets: [first, second] }, { entry: later, sets: [] }],
    })
    expect(await repository.getWorkoutDetail('missing')).toBeUndefined()
  })

  it('reads completed exercise history in order after the catalog exercise is renamed and archived', async () => {
    await repository.saveExercise(exercise)
    const older = { ...workout, id: 'older', completedAt: '2026-10-26T12:01:00.000Z' }
    const newer = { ...workout, id: 'newer', completedAt: '2026-10-26T12:02:00.000Z' }
    await repository.saveWorkout(workout)
    await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    await repository.saveWorkout(older)
    const olderEntry = await repository.addExerciseToWorkout({ workoutId: older.id, exerciseId: exercise.id, order: 0 })
    await repository.saveWorkout({ ...newer, completedAt: undefined })
    const newerEntry = await repository.addExerciseToWorkout({ workoutId: newer.id, exerciseId: exercise.id, order: 0 })
    const second = await repository.saveSet({ workoutExerciseId: newerEntry.id, order: 1, reps: 6 })
    const first = await repository.saveSet({ workoutExerciseId: newerEntry.id, order: 0, reps: 8 })
    await repository.saveWorkout(newer)
    await repository.saveExercise({ ...exercise, name: 'Renamed', archived: true, measurementMode: 'time' })

    expect(await repository.getExerciseHistory(exercise.id)).toEqual([
      { workout: newer, entry: newerEntry, sets: [first, second] },
      { workout: older, entry: olderEntry, sets: [] },
    ])
    expect(newerEntry.exerciseNameSnapshot).toBe('Assisted pull-up')
    expect(newerEntry.measurementModeSnapshot).toBe('reps-load')
  })

  it('calculates home stats for stored workouts using the supplied date', async () => {
    const today = new Date(2026, 9, 26, 18)
    const completion = new Date(2026, 9, 26, 17).toISOString()
    await repository.saveWorkout({ ...workout, completedAt: completion, startedAt: completion })
    await repository.saveWorkout({ ...workout, id: 'active' })

    expect(await repository.getHomeStats(today)).toEqual({
      completedWorkouts: 1, thisWeek: 1, dayStreak: 1, lastCompletedAt: completion,
    })
  })

  it('imports a v1 backup without folders and retains a workout whose template no longer exists', async () => {
    const { data, ...header } = makeBackup({ workouts: [{ ...workout, templateId: 'deleted-template' }] })
    const text = JSON.stringify({ ...header, formatVersion: 1, data: { ...data, templateFolders: undefined } })
    const parsed = parseBackup(text)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.backup.data.templateFolders).toEqual([])

    await repository.importBackup(parsed.backup, 'replace')
    expect(await repository.listTemplateFolders()).toEqual([])
    expect((await repository.getWorkout(workout.id))?.templateId).toBe('deleted-template')
  })

  it('round-trips all stores through JSON replace into a fresh database', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    await repository.saveTheme('dark')
    await repository.saveDefaultRestSeconds(45)
    await repository.saveLoadUnit('lb')
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const last = await repository.saveSet({ workoutExerciseId: entry.id, order: 2, reps: 7, loadAdjustmentKg: -2.5 })
    const first = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5, loadAdjustmentKg: 1.25 })
    const middle = await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 6, loadAdjustmentKg: 0 })
    const completed = await repository.completeWorkout(workout.id)
    const template = await repository.createTemplateFromWorkout(workout.id, 'Repeat')
    const folder = await repository.createTemplateFolder('Strength')
    await repository.moveTemplateToFolder(template.id, folder.id)
    const filedTemplate = await repository.getTemplate(template.id)
    const active = await repository.startOrResumeWorkout('Still logging')
    const activeEntry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: exercise.id, order: 0 })
    const checked = await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 0, reps: 5, completedAt: timestamp })
    const unchecked = await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 1, reps: 6, loadAdjustmentKg: 2 })
    await repository.updateSet({ ...unchecked, completedAt: undefined, reps: undefined })

    const exported = await repository.exportBackup()
    expect(exported.formatVersion).toBe(3)
    expect(exported.data.templateFolders).toEqual([folder])
    const parsed = parseBackup(serializeBackup(exported))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) throw new Error(parsed.error)
    const restored = new WorkoutRepository(newDatabaseName())
    await restored.importBackup(parsed.backup, 'replace')

    expect((await restored.exportBackup()).data).toEqual(parsed.backup.data)
    expect(await restored.getActiveWorkout()).toEqual(active)
    expect(await restored.listSets(activeEntry.id)).toMatchObject([
      { id: checked.id, completedAt: timestamp, reps: 5 },
      { id: unchecked.id, loadAdjustmentKg: 2 },
    ])
    const restoredPlanned = (await restored.listSets(activeEntry.id))[1]
    expect(restoredPlanned.completedAt).toBeUndefined()
    expect(restoredPlanned.reps).toBeUndefined()
    expect((await restored.getWorkoutDetail(completed.id))?.exercises[0].sets).toEqual([first, middle, last])
    expect(await restored.listTemplates()).toEqual([filedTemplate])
    expect(await restored.listTemplateFolders()).toEqual([folder])
    expect(await restored.getPreferences()).toEqual({ id: 'app', loadUnit: 'lb', defaultRestSeconds: 45, theme: 'dark' })
  })

  it('rejects a planned row in a completed workout on replace', async () => {
    const entry = {
      id: 'entry', workoutId: workout.id, exerciseId: exercise.id, order: 0,
      exerciseNameSnapshot: exercise.name, measurementModeSnapshot: exercise.measurementMode,
    }
    const set = { id: 'planned', workoutExerciseId: entry.id, order: 0, createdAt: timestamp, updatedAt: timestamp }
    const backup = { ...makeBackup({ workouts: [{ ...workout, completedAt: timestamp }], workoutExercises: [entry], sets: [set] }), formatVersion: 3 as const }
    await expect(repository.importBackup(backup, 'replace')).rejects.toThrow('Set "planned" in a completed workout must be marked complete.')
    expect(await repository.listWorkouts()).toEqual([])
  })

  it('rejects a merge that completes a workout still containing a planned row', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5 })
    await repository.updateSet({ ...set, completedAt: undefined })
    const completedWorkout = { ...workout, completedAt: timestamp }

    // Even a legacy backup must pass the invariant against planned rows already in the database.
    await expect(repository.importBackup(makeBackup({ workouts: [completedWorkout] }), 'merge'))
      .rejects.toThrow(`Set "${set.id}" in a completed workout must be marked complete.`)
    expect(await repository.getActiveWorkout()).toEqual(workout)
  })

  it('resolves a template folder from the destination on merge, but not on replace', async () => {
    const folder = { id: 'existing-folder', name: 'Strength', order: 0, createdAt: timestamp, updatedAt: timestamp }
    const template = { id: 'incoming-template', name: 'Circuit', exercises: [], createdAt: timestamp, updatedAt: timestamp, folderId: folder.id }
    const incoming = makeBackup({ templates: [template] })
    const parsed = parseBackup(JSON.stringify(incoming))
    if (!parsed.ok) throw new Error(parsed.error)

    await expect(repository.importBackup(parsed.backup, 'merge')).rejects.toThrow(/folder.*existing-folder.*not found/i)
    expect(await repository.listTemplates()).toEqual([])
    const db = await openWorkoutDatabase(databaseName)
    await db.add('templateFolders', folder)
    await expect(repository.importBackup(parsed.backup, 'replace')).rejects.toThrow(/folder.*existing-folder.*not found/i)
    expect(await repository.listTemplateFolders()).toEqual([folder])
    await repository.importBackup(parsed.backup, 'merge')
    expect(await repository.getTemplate(template.id)).toEqual(template)
  })

  it('replaces rather than retaining records and preferences omitted from the backup', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    await repository.saveTheme('dark')
    const replacement = makeBackup({ exercises: [{ ...exercise, id: 'replacement' }] })

    await repository.importBackup(replacement, 'replace')

    expect((await repository.exportBackup()).data).toEqual(replacement.data)
    expect(await repository.getPreferences()).toEqual({ id: 'app', loadUnit: 'kg' })
  })

  it('upserts merge conflicts, retains unrelated data, and unions starter IDs without replacing preferences', async () => {
    await repository.saveExercise(exercise)
    await repository.saveExercise({ ...exercise, id: 'unrelated' })
    await repository.saveWorkout(workout)
    await repository.saveTheme('dark')
    await repository.ensureStarterExercises()
    const existingIds = (await repository.getPreferences()).starterExerciseIds!
    const updated = { ...exercise, name: 'Updated on another device' }
    const completed = { ...workout, completedAt: timestamp }
    const newActive = { ...workout, id: 'next-active' }
    await repository.importBackup(makeBackup({
      exercises: [updated], workouts: [completed, newActive],
      preferences: { id: 'app', loadUnit: 'lb', theme: 'light', starterExerciseIds: [existingIds[0], 'other-starter'] },
    }), 'merge')

    expect(await repository.getExercise(exercise.id)).toEqual(updated)
    expect(await repository.getExercise('unrelated')).toBeDefined()
    expect(await repository.getWorkout(workout.id)).toEqual(completed)
    expect(await repository.getActiveWorkout()).toEqual(newActive)
    expect(await repository.getPreferences()).toEqual({
      id: 'app', loadUnit: 'kg', theme: 'dark', starterExerciseIds: [...existingIds, 'other-starter'],
    })
  })

  it('rejects a merge that creates a second active workout without writing other incoming records', async () => {
    await repository.saveWorkout(workout)
    const before = (await repository.exportBackup()).data
    const incoming = makeBackup({ workouts: [{ ...workout, id: 'second-active' }], exercises: [exercise] })

    await expect(repository.importBackup(incoming, 'merge')).rejects.toThrow(/one in-progress workout/i)
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it.each(['workout exercise', 'set'] as const)('rejects moving an existing %s to a different parent during merge', async (kind) => {
    const other = { ...workout, id: 'other-workout', completedAt: timestamp }
    await repository.saveWorkout(workout)
    await repository.saveWorkout(other)
    await repository.saveExercise(exercise)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const otherEntry = await repository.addExerciseToWorkout({ workoutId: other.id, exerciseId: exercise.id, order: 0 })
    const set = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 8 })
    const before = (await repository.exportBackup()).data
    const change = kind === 'workout exercise'
      ? { workoutExercises: [{ ...entry, workoutId: other.id }] }
      : { sets: [{ ...set, workoutExerciseId: otherEntry.id }] }
    const incoming = makeBackup({ ...change, exercises: [{ ...exercise, name: 'Unrelated update' }] })

    await expect(repository.importBackup(incoming, 'merge')).rejects.toThrow(new RegExp(`${kind}.*cannot move`, 'i'))
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it('validates incoming sets against existing snapshots during merge', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const set = { id: 'incoming', workoutExerciseId: entry.id, order: 0, reps: 4, createdAt: timestamp, updatedAt: timestamp }
    await repository.importBackup(makeBackup({ sets: [set] }), 'merge')
    expect(await repository.listSets(entry.id)).toEqual([{ ...set, completedAt: set.createdAt }])

    const updatedSet = { ...set, reps: 6, completedAt: timestamp }
    const updatedEntry = { ...entry, notes: 'Same workout' }
    await repository.importBackup(makeBackup({ workoutExercises: [updatedEntry], sets: [updatedSet] }), 'merge')
    expect(await repository.listWorkoutExercises(workout.id)).toEqual([updatedEntry])
    expect(await repository.listSets(entry.id)).toEqual([updatedSet])

    const before = (await repository.exportBackup()).data
    await expect(repository.importBackup(makeBackup({
      workoutExercises: [{ ...entry, measurementModeSnapshot: 'time' }],
    }), 'merge')).rejects.toThrow(/duration|repetitions/i)
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it('allows an absent catalog exercise but rejects dangling workout and set links', async () => {
    const entry = {
      id: 'entry', workoutId: workout.id, exerciseId: 'removed', order: 0,
      exerciseNameSnapshot: 'Removed exercise', measurementModeSnapshot: 'reps' as const,
    }
    const set = { id: 'set', workoutExerciseId: entry.id, order: 0, reps: 5, createdAt: timestamp, updatedAt: timestamp }
    await repository.importBackup(makeBackup({ workouts: [{ ...workout, completedAt: timestamp }], workoutExercises: [entry], sets: [set] }), 'replace')
    expect(await repository.getExercise('removed')).toBeUndefined()
    expect(await repository.getExerciseHistory('removed')).toMatchObject([{ entry, sets: [{ ...set, completedAt: set.createdAt }] }])

    const before = (await repository.exportBackup()).data
    await expect(repository.importBackup(makeBackup({ workoutExercises: [entry] }), 'replace')).rejects.toThrow(/workout.*not found/i)
    await expect(repository.importBackup(makeBackup({ sets: [set] }), 'replace')).rejects.toThrow(/workout exercise.*not found/i)
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it('leaves the database unchanged when an invalid record is found during replace', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    const before = (await repository.exportBackup()).data
    const invalid = makeBackup({ exercises: [{ ...exercise, name: '' }] })

    await expect(repository.importBackup(invalid, 'replace')).rejects.toThrow(/name/i)
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it('rolls back cleared stores and queued writes when IndexedDB cannot save a record', async () => {
    await repository.saveWorkout(workout)
    await repository.saveExercise(exercise)
    await repository.saveTheme('dark')
    const before = (await repository.exportBackup()).data
    const uncloneable = { ...exercise, legacyMetadata: () => 'not structured-cloneable' }
    const incoming = makeBackup({ exercises: [uncloneable], workouts: [{ ...workout, id: 'replacement' }] })

    await expect(repository.importBackup(incoming, 'replace')).rejects.toMatchObject({ name: 'DataCloneError' })
    expect((await repository.exportBackup()).data).toEqual(before)
  })

  it('excludes planned rows from completed history, personal bests, summaries, and recent-set prefill', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    const entry = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const logged = await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 5, loadAdjustmentKg: 2 })
    const planned = await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 20, loadAdjustmentKg: 10 })
    const later = new Date(Date.parse(logged.createdAt) + 1).toISOString()
    await repository.updateSet({ ...planned, createdAt: later, completedAt: undefined })
    expect(await repository.listSets(entry.id)).toHaveLength(2)
    expect((await repository.getWorkoutDetail(workout.id))?.exercises[0].sets).toHaveLength(2)
    await repository.completeWorkout(workout.id)

    expect(await repository.listCompletedWorkoutSummaries()).toMatchObject([{ setCount: 1 }])
    expect(await repository.getExercisePersonalBests(exercise.id)).toEqual({
      completedSetCount: 1, totalReps: 5, maxReps: 5, greatestLoadAdjustmentKg: 2,
    })
    expect(await repository.getRecentSetForExercise(exercise.id)).toEqual(logged)
    expect(await repository.getExerciseHistory(exercise.id)).toMatchObject([{ sets: [logged] }])
    expect(await repository.getWorkoutDetail(workout.id)).toMatchObject({ exercises: [{ sets: [logged] }] })
  })

  it('returns the most recent set only from a completed workout', async () => {
    await repository.saveExercise(exercise)
    const active = await repository.startOrResumeWorkout('Current')
    const activeEntry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: exercise.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 0, reps: 12, loadAdjustmentKg: 20 })
    expect(await repository.getRecentSetForExercise(exercise.id)).toBeUndefined()

    await repository.completeWorkout(active.id)
    const recent = await repository.getRecentSetForExercise(exercise.id)
    expect(recent?.reps).toBe(12)
    expect(recent?.loadAdjustmentKg).toBe(20)
  })

  it.each([undefined, '  '])('persists the start-time name for a new workout with name %j', async (name) => {
    const now = new Date(2026, 0, 1, 5)
    const started = await repository.startOrResumeWorkout(name, now)

    expect(await repository.getWorkout(started.id)).toMatchObject({
      name: 'Early morning workout', startedAt: now.toISOString(),
    })
  })

  it('resumes one active workout instead of creating duplicates', async () => {
    const started = await repository.startOrResumeWorkout('Today')
    const resumed = await repository.startOrResumeWorkout('Ignored duplicate name')

    expect(resumed.id).toBe(started.id)
    expect(resumed.name).toBe('Today')
    expect(await repository.listWorkouts()).toHaveLength(1)
  })

  it('persists workout exercise reordering and rejects incomplete order lists', async () => {
    await repository.saveExercise(exercise)
    const secondExercise = { ...exercise, id: 'exercise-2', name: 'Push-up', measurementMode: 'reps' as const }
    await repository.saveExercise(secondExercise)
    await repository.saveWorkout(workout)
    const first = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })
    const second = await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: secondExercise.id, order: 1 })

    await expect(repository.reorderWorkoutExercises(workout.id, [second.id, first.id])).resolves.toMatchObject([
      { id: second.id, order: 0 },
      { id: first.id, order: 1 },
    ])
    expect(await repository.listWorkoutExercises(workout.id)).toMatchObject([
      { id: second.id, order: 0 },
      { id: first.id, order: 1 },
    ])
    await expect(repository.reorderWorkoutExercises(workout.id, [first.id])).rejects.toThrow(/does not match/i)
  })

  it('prevents adding the same exercise to a workout twice', async () => {
    await repository.saveExercise(exercise)
    await repository.saveWorkout(workout)
    await repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 0 })

    await expect(repository.addExerciseToWorkout({ workoutId: workout.id, exerciseId: exercise.id, order: 1 }))
      .rejects.toThrow(/already in the workout.*add another set/i)
    expect(await repository.listWorkoutExercises(workout.id)).toHaveLength(1)
  })

  it('saves a workout as a repeatable template and starts a fresh session from it', async () => {
    await repository.saveExercise(exercise)
    const source = await repository.startOrResumeWorkout('Strength A')
    const entry = await repository.addExerciseToWorkout({
      workoutId: source.id,
      exerciseId: exercise.id,
      order: 0,
      defaultRestSeconds: 90,
    })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 0, reps: 12, loadAdjustmentKg: 20, restSecondsAfter: 90 })
    await repository.saveSet({ workoutExerciseId: entry.id, order: 1, reps: 12, loadAdjustmentKg: 20, restSecondsAfter: 150 })
    await repository.completeWorkout(source.id)

    const template = await repository.createTemplateFromWorkout(source.id, 'Strength A Template')
    expect(template.exercises[0].targetSets).toEqual([
      { reps: 12, durationSeconds: undefined, loadAdjustmentKg: 20, restSecondsAfter: 90 },
      { reps: 12, durationSeconds: undefined, loadAdjustmentKg: 20, restSecondsAfter: 150 },
    ])
    expect(template.exercises[0].defaultRestSeconds).toBe(90)

    const nextWorkout = await repository.startWorkoutFromTemplate(template.id)
    expect(nextWorkout.name).toBe('Strength A Template')
    expect((await repository.getWorkout(nextWorkout.id))?.templateId).toBe(template.id)
    const plannedExercise = (await repository.listWorkoutExercises(nextWorkout.id))[0]
    expect(plannedExercise.targetSets).toEqual(template.exercises[0].targetSets)
    expect(plannedExercise.defaultRestSeconds).toBe(90)
    expect(await repository.listSets(plannedExercise.id)).toEqual([])

    await repository.deleteTemplate(template.id)
    expect(await repository.listTemplates()).toEqual([])
  })

  it('reports highest reps, longest duration and load only from completed workout sets', async () => {
    await repository.saveExercise(exercise)
    const active = await repository.startOrResumeWorkout()
    const activeEntry = await repository.addExerciseToWorkout({ workoutId: active.id, exerciseId: exercise.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: activeEntry.id, order: 0, reps: 20, loadAdjustmentKg: 40 })
    expect(await repository.getExercisePersonalBests(exercise.id)).toEqual({})

    await repository.completeWorkout(active.id)
    const completed = await repository.getExercisePersonalBests(exercise.id)
    expect(completed.maxReps).toBe(20)
    expect(completed.greatestLoadAdjustmentKg).toBe(40)
  })

  it('counts completed time-based sets and persists the preferred default rest', async () => {
    const timed: Exercise = { ...exercise, id: 'plank-1', name: 'Plank', measurementMode: 'time' }
    await repository.saveExercise(timed)
    await repository.saveDefaultRestSeconds(90)
    expect((await repository.getPreferences()).defaultRestSeconds).toBe(90)

    const session = await repository.startOrResumeWorkout()
    const workoutExercise = await repository.addExerciseToWorkout({ workoutId: session.id, exerciseId: timed.id, order: 0 })
    await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 0, durationSeconds: 45 })
    await repository.saveSet({ workoutExerciseId: workoutExercise.id, order: 1, durationSeconds: 60 })
    await repository.completeWorkout(session.id)

    expect(await repository.getExercisePersonalBests(timed.id)).toMatchObject({
      completedSetCount: 2,
      totalDurationSeconds: 105,
      longestDurationSeconds: 60,
    })
  })
})
