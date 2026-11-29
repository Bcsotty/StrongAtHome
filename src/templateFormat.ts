import type { TemplateFolder, TemplateSummary, WorkoutTemplate } from './domain/types'

/** Exercise snapshot names joined for a template card. */
export function templateExerciseSummary(template: WorkoutTemplate): string {
  return template.exercises.map((exercise) => exercise.exerciseNameSnapshot).join(', ')
}

export interface TemplateGroups {
  folders: Array<{ folder: TemplateFolder; items: TemplateSummary[] }>
  unfiled: TemplateSummary[]
}

/** Splits template summaries into folder sections (in folder order, empty folders included) and unfiled ones. */
export function groupTemplates(summaries: TemplateSummary[], folders: TemplateFolder[]): TemplateGroups {
  const known = new Set(folders.map((folder) => folder.id))
  return {
    folders: folders.map((folder) => ({ folder, items: summaries.filter((item) => item.template.folderId === folder.id) })),
    unfiled: summaries.filter((item) => item.template.folderId === undefined || !known.has(item.template.folderId)),
  }
}
