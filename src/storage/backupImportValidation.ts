import type { SetEntry, Workout, WorkoutExercise, WorkoutTemplate } from '../domain/types'
import { assertTemplateExerciseLimits, assertTotalTemplateTargetSets, assertValid, validateSetEntry } from '../domain/validation'
import { BACKUP_RECORD_LIMITS } from './backup'
import { assertWorkoutSetLimits } from './workoutSetLimits'

const recordLabels = {
  exercises: 'exercises', workouts: 'workouts', workoutExercises: 'workout exercises', sets: 'sets',
  templates: 'templates', templateFolders: 'template folders', starterExerciseIds: 'starter exercise IDs',
} as const

type MergedRecord = keyof typeof recordLabels

export function validateMergedRecordCounts(counts: Record<MergedRecord, number>): void {
  for (const key of Object.keys(recordLabels) as MergedRecord[]) {
    const limit = BACKUP_RECORD_LIMITS[key]
    const label = recordLabels[key]
    if (counts[key] > limit) {
      const remove = key === 'templateFolders' ? 'folders' : label
      throw new Error(`Merging would exceed the limit of ${limit} ${label}. Use Replace or remove some ${remove} first.`)
    }
  }
}

export function validateImportedTemplates(templates: Iterable<WorkoutTemplate>, folderIds: ReadonlySet<string>): void {
  let total = 0
  for (const template of templates) {
    assertTemplateExerciseLimits(template.exercises)
    for (const { targetSets } of template.exercises) {
      total += targetSets.length
      assertTotalTemplateTargetSets(total)
    }
    if (template.folderId !== undefined && !folderIds.has(template.folderId)) {
      throw new Error(`Template folder "${template.folderId}" not found for template "${template.id}".`)
    }
  }
}

export function validateImportedWorkoutRows(
  workouts: ReadonlyMap<string, Workout>, entries: ReadonlyMap<string, WorkoutExercise>, sets: Iterable<SetEntry>, importedAt: number,
): void {
  const latestActiveTime = importedAt + 24 * 60 * 60 * 1000
  let activeId: string | undefined
  for (const workout of workouts.values()) {
    if (workout.completedAt !== undefined) continue
    if (activeId !== undefined) throw new Error('Cannot import: only one in-progress workout is allowed.')
    if (Date.parse(workout.startedAt) > latestActiveTime) {
      throw new Error('The in-progress workout start time cannot be more than 24 hours in the future.')
    }
    activeId = workout.id
  }
  for (const entry of entries.values()) {
    if (!workouts.has(entry.workoutId)) throw new Error(`Workout "${entry.workoutId}" not found for entry "${entry.id}".`)
  }
  const countByEntry = new Map<string, number>()
  let activeSetCount = 0
  for (const set of sets) {
    const entry = entries.get(set.workoutExerciseId)
    if (!entry) throw new Error(`Workout exercise "${set.workoutExerciseId}" not found for set "${set.id}".`)
    if (entry.workoutId === activeId) {
      if (set.completedAt !== undefined && Date.parse(set.completedAt) > latestActiveTime) {
        throw new Error('A set in the in-progress workout cannot be completed more than 24 hours in the future.')
      }
      const count = (countByEntry.get(entry.id) ?? 0) + 1
      assertWorkoutSetLimits(count, ++activeSetCount)
      countByEntry.set(entry.id, count)
    } else if (set.completedAt === undefined) {
      throw new Error(`Set "${set.id}" in a completed workout must be marked complete.`)
    }
    assertValid(set, (record) => validateSetEntry(record, entry.measurementModeSnapshot))
  }
}
