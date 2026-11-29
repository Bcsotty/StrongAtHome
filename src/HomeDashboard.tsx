import { useId, useState } from 'react'
import './dashboard.css'
import { useConfirm } from './ConfirmDialog'
import { displayWorkoutName } from './domain/workoutNames'
import type { TemplateFolder, TemplateSummary } from './domain/types'
import { MoveTemplateSheet } from './MoveTemplateSheet'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import type { TemplateCardActions } from './TemplateCard'
import { TemplateDragGhost } from './TemplateDragGhost'
import { TemplateFolderSection } from './TemplateFolderSection'
import { TemplatePreview } from './TemplatePreview'
import { UNFILED_DROP_KEY, dropKeyFor, dropStateFor, folderIdForDropKey, moveAnnouncement } from './templateDrag'
import { templateExerciseSummary } from './templateFormat'
import { useTemplateDrag } from './useTemplateDrag'
import { useTemplateLibrary } from './useTemplateLibrary'

/**
 * Home's workout launcher: quick start plus the template library (folders, cards, preview).
 * Container component: it owns the dialogs and wires `useTemplateLibrary` to presentational pieces.
 */
export function HomeDashboard({ repository = workoutRepository, onOpenWorkout, onCreateTemplate, onEditTemplate }: {
  repository?: WorkoutRepository
  /** Open the active workout screen. */
  onOpenWorkout: () => void
  onCreateTemplate: () => void
  onEditTemplate: (templateId: string) => void
}) {
  const { data, groups, error, actions } = useTemplateLibrary(repository)
  const { confirm, prompt, dialog } = useConfirm()
  const resumeId = useId()
  const [now] = useState(() => new Date())
  const [previewId, setPreviewId] = useState<string>()
  const [movingId, setMovingId] = useState<string>()
  const [announcement, setAnnouncement] = useState('')

  const findSummary = (id: string | undefined) => data?.summaries.find((item) => item.template.id === id)
  const preview = findSummary(previewId)
  const moving = findSummary(movingId)

  async function startEmpty() {
    if (await actions.startEmptyWorkout()) onOpenWorkout()
  }

  async function startFromTemplate(templateId: string) {
    if (await actions.startFromTemplate(templateId)) onOpenWorkout()
  }

  async function createFolder() {
    const name = await prompt({ title: 'New folder', label: 'Folder name', confirmLabel: 'Create folder' })
    if (name !== null) await actions.createFolder(name)
  }

  async function renameFolder(folder: TemplateFolder) {
    const name = await prompt({ title: 'Rename folder', label: 'Folder name', defaultValue: folder.name, confirmLabel: 'Rename' })
    if (name !== null) await actions.renameFolder(folder.id, name)
  }

  async function deleteFolder(folder: TemplateFolder) {
    const confirmed = await confirm({
      title: `Delete the “${folder.name}” folder?`,
      message: 'Its templates are kept and move to My templates.',
      confirmLabel: 'Delete folder',
      destructive: true,
    })
    if (confirmed) await actions.deleteFolder(folder.id)
  }

  async function deleteTemplate({ template }: TemplateSummary) {
    const confirmed = await confirm({
      title: `Delete the “${template.name}” template?`,
      message: 'The template will be deleted. Workouts you have already logged are not affected.',
      confirmLabel: 'Delete template',
      destructive: true,
    })
    if (confirmed) await actions.deleteTemplate(template.id)
  }

  /** Drag-and-drop move; "Move to folder" in the card menu remains the accessible equivalent. */
  async function dropTemplate(templateId: string, dropKey: string) {
    const summary = findSummary(templateId)
    const destination = dropKey === UNFILED_DROP_KEY ? undefined : data?.folders.find((folder) => folder.id === dropKey)
    if (!summary || (dropKey !== UNFILED_DROP_KEY && !destination)) return
    if (await actions.moveTemplate(templateId, folderIdForDropKey(dropKey))) {
      setAnnouncement(moveAnnouncement(summary.template.name, destination?.name ?? 'My templates'))
    }
  }

  const { drag, containerProps } = useTemplateDrag({ onDrop: (templateId, dropKey) => void dropTemplate(templateId, dropKey) })
  const dragged = drag && findSummary(drag.templateId)

  const cardActions: TemplateCardActions = {
    onOpen: ({ template }) => setPreviewId(template.id),
    onEdit: ({ template }) => onEditTemplate(template.id),
    onDuplicate: ({ template }) => void actions.duplicateTemplate(template.id),
    onMove: ({ template }) => setMovingId(template.id),
    onDelete: (summary) => void deleteTemplate(summary),
  }

  const empty = data !== undefined && data.summaries.length === 0 && data.folders.length === 0

  return (
    <>
      <section className="quick-start" aria-labelledby="quick-start-title">
        <p className="eyebrow"><span className="status-dot" /> YOUR TRAINING, YOUR PACE</p>
        <h2 id="quick-start-title" className="dashboard-heading">Quick start</h2>
        {data?.activeWorkout ? (
          <button className="start-button" type="button" aria-labelledby={`${resumeId}-label`} aria-describedby={`${resumeId}-name`} onClick={onOpenWorkout}>
            <span className="play-icon" aria-hidden="true">▶</span>
            <span className="start-button-copy">
              <span id={`${resumeId}-label`}>Resume workout</span>
              <span id={`${resumeId}-name`} className="start-button-name">{displayWorkoutName(data.activeWorkout)}</span>
            </span>
            <span className="button-arrow" aria-hidden="true">↗</span>
          </button>
        ) : (
          <button className="start-button" type="button" disabled={data === undefined} onClick={() => void startEmpty()}>
            <span className="play-icon" aria-hidden="true">▶</span>
            Start an empty workout
            <span className="button-arrow" aria-hidden="true">↗</span>
          </button>
        )}
      </section>

      <section className="templates-section" aria-labelledby="templates-title" data-dragging={drag ? "" : undefined} {...containerProps}>
        <div className="templates-heading">
          <h2 id="templates-title" className="dashboard-heading">Templates</h2>
          <div className="templates-heading-actions">
            <button type="button" className="template-heading-button" onClick={() => void createFolder()}>New folder</button>
            <button type="button" className="template-heading-button is-primary" onClick={onCreateTemplate}>+ Template</button>
          </div>
        </div>

        {error && <p className="catalog-error" role="alert">{error}</p>}
        {data === undefined && !error && <p className="template-folder-empty" role="status">Loading templates…</p>}
        {empty && <p className="template-folder-empty">No templates yet. Plan a routine with + Template and start it in one tap.</p>}

        {groups?.folders.map(({ folder, items }) => (
          <TemplateFolderSection
            key={folder.id}
            title={folder.name}
            listLabel={`${folder.name} templates`}
            items={items}
            now={now}
            cardActions={cardActions}
            dropKey={folder.id}
            dropState={dropStateFor(drag, folder.id)}
            liftedTemplateId={drag?.templateId}
            menu={{
              label: `Actions for folder ${folder.name}`,
              items: [
                { label: 'Rename', onSelect: () => void renameFolder(folder) },
                { label: 'Delete', onSelect: () => void deleteFolder(folder), destructive: true },
              ],
            }}
          />
        ))}
        {groups && (groups.unfiled.length > 0 || drag) && (
          <TemplateFolderSection
            title="My templates" listLabel="My templates" items={groups.unfiled} now={now} cardActions={cardActions}
            dropKey={dropKeyFor(undefined)} dropState={dropStateFor(drag, dropKeyFor(undefined))} liftedTemplateId={drag?.templateId}
          />
        )}
        <p className="sr-only" role="status">{announcement}</p>
        {drag && dragged && <TemplateDragGhost drag={drag} name={dragged.template.name} summary={templateExerciseSummary(dragged.template)} />}
      </section>

      {preview && data && (
        <TemplatePreview
          summary={preview}
          now={now}
          categories={data.categories}
          hasActiveWorkout={data.activeWorkout !== undefined}
          onStart={() => startFromTemplate(preview.template.id)}
          onResume={onOpenWorkout}
          onEdit={() => { setPreviewId(undefined); onEditTemplate(preview.template.id) }}
          onClose={() => setPreviewId(undefined)}
        />
      )}
      {moving && data && (
        <MoveTemplateSheet
          template={moving.template}
          folders={data.folders}
          onClose={() => setMovingId(undefined)}
          onChoose={(folderId) => { setMovingId(undefined); void actions.moveTemplate(moving.template.id, folderId) }}
        />
      )}
      {dialog}
    </>
  )
}
