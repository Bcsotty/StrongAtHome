import { useCallback, useEffect, useReducer, useState } from 'react'
import type { LoadUnit, TemplateFolder, WorkoutTemplate } from './domain/types'
import { DomainValidationError } from './domain/validation'
import type { WorkoutRepository } from './storage/repository'
import { buildTemplateInput, draftFromTemplate, emptyDraft, templateDraftReducer } from './templateDraft'

export type EditorStatus = 'loading' | 'ready' | 'missing' | 'failed'

/** Screen state for the template editor: loads the template, unit and folders, and saves the draft. */
export function useTemplateEditor(repository: WorkoutRepository, templateId: string | undefined, onSaved: (template: WorkoutTemplate) => void) {
  const [draft, dispatch] = useReducer(templateDraftReducer, undefined, () => emptyDraft())
  const [status, setStatus] = useState<EditorStatus>('loading')
  const [unit, setUnit] = useState<LoadUnit>('kg')
  const [folders, setFolders] = useState<TemplateFolder[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [folderError, setFolderError] = useState<string>()

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await repository.ensureStarterExercises() // So the exercise picker is not empty on a fresh install.
        const [preferences, folderList, template] = await Promise.all([
          repository.getPreferences(),
          repository.listTemplateFolders(),
          templateId === undefined ? undefined : repository.getTemplate(templateId),
        ])
        if (!active) return
        setUnit(preferences.loadUnit)
        setFolders(folderList)
        if (templateId !== undefined) {
          if (!template) {
            setStatus('missing')
            return
          }
          dispatch({ type: 'load', draft: draftFromTemplate(template, preferences.loadUnit) })
        }
        setStatus('ready')
      } catch {
        if (active) setStatus('failed')
      }
    })()
    return () => { active = false }
  }, [repository, templateId])

  const save = useCallback(async () => {
    const result = buildTemplateInput(draft, unit)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setErrors([])
    setSaving(true)
    try {
      const saved = templateId === undefined
        ? await repository.createTemplate(result.input)
        : await repository.updateTemplate(templateId, result.input)
      onSaved(saved)
    } catch (reason) {
      setErrors(reason instanceof DomainValidationError ? reason.issues
        : [reason instanceof Error ? reason.message : 'Could not save this template. Please try again.'])
      setSaving(false)
    }
  }, [draft, onSaved, repository, templateId, unit])

  /** Creates a folder and selects it in the draft. Resolves false (with `folderError` set) when creation fails. */
  const createFolder = useCallback(async (name: string) => {
    setFolderError(undefined)
    try {
      const folder = await repository.createTemplateFolder(name)
      setFolders((current) => [...current, folder])
      dispatch({ type: 'folder', value: folder.id })
      return true
    } catch (reason) {
      setFolderError(reason instanceof DomainValidationError ? reason.issues.join(' ') : 'Could not create the folder.')
      return false
    }
  }, [repository])

  return { draft, dispatch, status, unit, folders, errors, saving, save, createFolder, folderError }
}
