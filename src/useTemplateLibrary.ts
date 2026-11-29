import { useCallback, useEffect, useMemo, useState } from 'react'
import type { TemplateFolder, TemplateSummary, Workout } from './domain/types'
import type { WorkoutRepository } from './storage/repository'
import { groupTemplates } from './templateFormat'

export interface TemplateLibraryData {
  summaries: TemplateSummary[]
  folders: TemplateFolder[]
  activeWorkout?: Workout
  /** Catalog category by exercise ID (archived exercises included), for the preview's body-part rows. */
  categories: Map<string, string>
}

const reasonText = (reason: unknown, fallback: string) => reason instanceof Error && reason.message ? reason.message : fallback

/**
 * Screen state for the Home dashboard: templates, folders, the active workout, and the actions on them.
 * Every action resolves to true on success; on failure it sets `error` and resolves to false.
 */
export function useTemplateLibrary(repository: WorkoutRepository) {
  const [data, setData] = useState<TemplateLibraryData>()
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    const [summaries, folders, activeWorkout, exercises] = await Promise.all([
      repository.listTemplateSummaries(),
      repository.listTemplateFolders(),
      repository.getActiveWorkout(),
      repository.listExercises(true),
    ])
    const categories = new Map(exercises.flatMap((exercise) => exercise.category ? [[exercise.id, exercise.category] as const] : []))
    setData({ summaries, folders, activeWorkout, categories })
  }, [repository])

  useEffect(() => {
    let active = true
    reload().catch(() => { if (active) setError('Could not load your templates. Please try again.') })
    return () => { active = false }
  }, [reload])

  const attempt = useCallback(async <T,>(work: () => Promise<T>, fallback: string, refresh = true): Promise<T | undefined> => {
    setError('')
    try {
      const result = await work()
      if (refresh) await reload()
      return result
    } catch (reason) {
      setError(reasonText(reason, fallback))
      return undefined
    }
  }, [reload])

  const actions = useMemo(() => ({
    startEmptyWorkout: () => attempt(() => repository.startOrResumeWorkout(), 'Could not start the workout. Please try again.', false),
    startFromTemplate: (templateId: string) => attempt(() => repository.startWorkoutFromTemplate(templateId, undefined, { seedPlannedSets: true }), 'Could not start this template. Please try again.', false),
    createFolder: (name: string) => attempt(() => repository.createTemplateFolder(name), 'Could not create the folder.'),
    renameFolder: (id: string, name: string) => attempt(() => repository.renameTemplateFolder(id, name), 'Could not rename the folder.'),
    deleteFolder: (id: string) => attempt(() => repository.deleteTemplateFolder(id), 'Could not delete the folder.'),
    duplicateTemplate: (id: string) => attempt(() => repository.duplicateTemplate(id), 'Could not duplicate the template.'),
    moveTemplate: (id: string, folderId: string | undefined) => attempt(async () => { await repository.moveTemplateToFolder(id, folderId); return true }, 'Could not move the template.'),
    deleteTemplate: (id: string) => attempt(() => repository.deleteTemplate(id), 'Could not delete the template.'),
  }), [attempt, repository])

  const groups = useMemo(() => data && groupTemplates(data.summaries, data.folders), [data])

  return { data, groups, error, actions }
}
