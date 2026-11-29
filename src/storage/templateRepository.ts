import { createId, nowIso } from '../domain/ids'
import type { TemplateFolder, TemplateInput, TemplateSummary, WorkoutTemplate } from '../domain/types'
import {
  assertTemplateExerciseLimits, assertTotalTemplateTargetSets, assertValid, DomainValidationError, DUPLICATE_TEMPLATE_EXERCISES,
  MAX_ORDER, MAX_TEMPLATE_NAME_LENGTH, validateTemplateFolder, validateTemplateName, validateWorkoutTemplate,
} from '../domain/validation'
import { openWorkoutDatabase } from './database'

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
const byFolderOrder = (a: TemplateFolder, b: TemplateFolder) => a.order - b.order || byName(a, b)

function requireTemplate(template: WorkoutTemplate | undefined): WorkoutTemplate {
  if (!template) throw new Error('Template not found.')
  return template
}

function checkFolder(folderId: string | undefined, folder: TemplateFolder | undefined): void {
  if (folderId !== undefined && !folder) throw new Error(`Template folder "${folderId}" not found.`)
}

function changeFolder(template: WorkoutTemplate, folderId: string | undefined, updatedAt: string): WorkoutTemplate {
  const updated = { ...template, updatedAt }
  if (folderId === undefined) delete updated.folderId
  else updated.folderId = folderId
  return updated
}

async function checkTemplateBudget(store: { getAll(): Promise<WorkoutTemplate[]> }, template: WorkoutTemplate): Promise<void> {
  let total = 0
  for (const { targetSets } of template.exercises) total += targetSets.length
  assertTotalTemplateTargetSets(total)
  for (const existing of await store.getAll()) {
    if (existing.id === template.id) continue
    for (const { targetSets } of existing.exercises) {
      total += targetSets.length
      assertTotalTemplateTargetSets(total)
    }
  }
}

export class TemplateRepository {
  private readonly databaseName?: string

  constructor(databaseName?: string) {
    this.databaseName = databaseName
  }

  private database() {
    return openWorkoutDatabase(this.databaseName)
  }

  async getTemplate(id: string): Promise<WorkoutTemplate | undefined> {
    return (await this.database()).get('templates', id)
  }

  async listTemplates(): Promise<WorkoutTemplate[]> {
    return (await (await this.database()).getAll('templates')).sort(byName)
  }

  async listTemplateSummaries(): Promise<TemplateSummary[]> {
    const tx = (await this.database()).transaction(['templates', 'workouts'])
    void tx.done.catch(() => {})
    const templates = (await tx.objectStore('templates').getAll()).sort(byName)
    const byTemplate = tx.objectStore('workouts').index('by-template')
    const summaries = await Promise.all(templates.map(async (template): Promise<TemplateSummary> => {
      let latestTime = -Infinity
      let lastPerformedAt: string | undefined
      for (const { completedAt } of await byTemplate.getAll(template.id)) {
        if (completedAt === undefined) continue
        const completedTime = Date.parse(completedAt)
        if (completedTime > latestTime) {
          latestTime = completedTime
          lastPerformedAt = completedAt
        }
      }
      return lastPerformedAt === undefined ? { template } : { template, lastPerformedAt }
    }))
    await tx.done
    return summaries
  }

  createTemplate(input: TemplateInput): Promise<WorkoutTemplate> {
    return this.writeTemplate(input)
  }

  updateTemplate(id: string, input: TemplateInput): Promise<WorkoutTemplate> {
    return this.writeTemplate(input, id)
  }

  private async writeTemplate(input: TemplateInput, id?: string): Promise<WorkoutTemplate> {
    const name = input.name.trim()
    assertValid(name, validateTemplateName)
    if (!input.exercises.length) throw new DomainValidationError(['Add at least one exercise to the template.'])
    assertTemplateExerciseLimits(input.exercises)
    if (new Set(input.exercises.map(({ exerciseId }) => exerciseId)).size !== input.exercises.length) {
      throw new DomainValidationError([DUPLICATE_TEMPLATE_EXERCISES])
    }
    if (input.exercises.some(({ targetSets }) => !targetSets.length)) {
      throw new DomainValidationError(['Each exercise must have at least one target set.'])
    }

    const tx = (await this.database()).transaction(['exercises', 'templateFolders', 'templates'], 'readwrite')
    void tx.done.catch(() => {})
    const templates = tx.objectStore('templates')
    const catalog = tx.objectStore('exercises')
    const folderId = input.folderId
    const [previous, folder, exercises] = await Promise.all([
      id === undefined ? undefined : templates.get(id),
      folderId === undefined ? undefined : tx.objectStore('templateFolders').get(folderId),
      Promise.all(input.exercises.map(({ exerciseId }) => catalog.get(exerciseId))),
    ])
    if (id !== undefined) requireTemplate(previous)
    checkFolder(folderId, folder)
    const existingIds = new Map(previous?.exercises.map((entry) => [entry.exerciseId, entry.id]))
    const timestamp = nowIso()
    const template: WorkoutTemplate = {
      id: previous?.id ?? createId(),
      name,
      ...(folderId !== undefined && { folderId }),
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
      exercises: input.exercises.map((entry, order) => {
        const exercise = exercises[order]
        if (!exercise) throw new Error(`Exercise "${entry.exerciseId}" not found in the catalog.`)
        if (exercise.archived) throw new Error(`Exercise "${exercise.name}" is archived.`)
        return {
          ...entry,
          id: existingIds.get(entry.exerciseId) ?? createId(),
          order,
          exerciseNameSnapshot: exercise.name,
          measurementModeSnapshot: exercise.measurementMode,
        }
      }),
    }
    assertValid(template, validateWorkoutTemplate)
    await checkTemplateBudget(templates, template)
    await Promise.all([previous ? templates.put(template) : templates.add(template), tx.done])
    return template
  }

  async duplicateTemplate(id: string): Promise<WorkoutTemplate> {
    const tx = (await this.database()).transaction('templates', 'readwrite')
    void tx.done.catch(() => {})
    const source = requireTemplate(await tx.store.get(id))
    assertTemplateExerciseLimits(source.exercises)
    const timestamp = nowIso()
    const suffix = ' (copy)'
    const copy: WorkoutTemplate = {
      ...source,
      id: createId(),
      name: `${source.name.slice(0, MAX_TEMPLATE_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`,
      exercises: source.exercises.map((exercise) => ({ ...exercise, id: createId() })),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    assertValid(copy, validateWorkoutTemplate)
    await checkTemplateBudget(tx.store, copy)
    await Promise.all([tx.store.add(copy), tx.done])
    return copy
  }

  async moveTemplateToFolder(templateId: string, folderId: string | undefined): Promise<void> {
    const tx = (await this.database()).transaction(['templates', 'templateFolders'], 'readwrite')
    void tx.done.catch(() => {})
    const templates = tx.objectStore('templates')
    const [template, folder] = await Promise.all([
      templates.get(templateId),
      folderId === undefined ? undefined : tx.objectStore('templateFolders').get(folderId),
    ])
    const existing = requireTemplate(template)
    checkFolder(folderId, folder)
    await Promise.all([templates.put(changeFolder(existing, folderId, nowIso())), tx.done])
  }

  async saveTemplate(template: WorkoutTemplate): Promise<void> {
    assertTemplateExerciseLimits(template.exercises)
    assertValid(template, validateWorkoutTemplate)
    const tx = (await this.database()).transaction(['templates', 'templateFolders'], 'readwrite')
    void tx.done.catch(() => {})
    const folderId = template.folderId
    if (folderId !== undefined) checkFolder(folderId, await tx.objectStore('templateFolders').get(folderId))
    const templates = tx.objectStore('templates')
    await checkTemplateBudget(templates, template)
    await Promise.all([templates.put(template), tx.done])
  }

  async deleteTemplate(id: string): Promise<void> {
    await (await this.database()).delete('templates', id)
  }

  async listTemplateFolders(): Promise<TemplateFolder[]> {
    const folders = await (await this.database()).getAllFromIndex('templateFolders', 'by-order')
    return folders.sort(byFolderOrder)
  }

  /** Duplicate names are allowed; distinguish folders by ID, not by name. */
  async createTemplateFolder(name: string): Promise<TemplateFolder> {
    const tx = (await this.database()).transaction('templateFolders', 'readwrite')
    void tx.done.catch(() => {})
    const last = await tx.store.index('by-order').openKeyCursor(null, 'prev')
    const nextOrder = (last?.key ?? -1) + 1
    const toReindex = nextOrder > MAX_ORDER
      ? (await tx.store.index('by-order').getAll()).sort(byFolderOrder)
      : undefined
    const timestamp = nowIso()
    const folder = assertValid({
      id: createId(), name: name.trim(), order: toReindex?.length ?? nextOrder, createdAt: timestamp, updatedAt: timestamp,
    }, validateTemplateFolder)
    await Promise.all([
      ...(toReindex ?? []).map((existing, order) => tx.store.put({ ...existing, order })),
      tx.store.add(folder),
      tx.done,
    ])
    return folder
  }

  async renameTemplateFolder(id: string, name: string): Promise<TemplateFolder> {
    const tx = (await this.database()).transaction('templateFolders', 'readwrite')
    void tx.done.catch(() => {})
    const existing = await tx.store.get(id)
    if (!existing) throw new Error(`Template folder "${id}" not found.`)
    const folder = assertValid({ ...existing, name: name.trim(), updatedAt: nowIso() }, validateTemplateFolder)
    await Promise.all([tx.store.put(folder), tx.done])
    return folder
  }

  async deleteTemplateFolder(id: string): Promise<void> {
    const tx = (await this.database()).transaction(['templateFolders', 'templates'], 'readwrite')
    void tx.done.catch(() => {})
    const templates = tx.objectStore('templates')
    const affected = (await templates.getAll()).filter((template) => template.folderId === id)
    const timestamp = nowIso()
    await Promise.all([
      ...affected.map((template) => templates.put(changeFolder(template, undefined, timestamp))),
      tx.objectStore('templateFolders').delete(id),
      tx.done,
    ])
  }
}
