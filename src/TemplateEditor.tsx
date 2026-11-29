import { useId, useState, type Dispatch } from 'react'
import './dashboard.css'
import './templateEditor.css'
import { useConfirm } from './ConfirmDialog'
import type { LoadUnit, WorkoutTemplate } from './domain/types'
import { MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE } from './domain/validation'
import { ExercisePicker } from './ExercisePicker'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import type { ExerciseDraft, TemplateDraftAction } from './templateDraft'
import { measurementModeLabel, usesLoad, usesReps, usesTime } from './measurement'
import { useTemplateEditor } from './useTemplateEditor'

function ExerciseEditor({ exercise, index, count, unit, dispatch }: {
  exercise: ExerciseDraft
  index: number
  count: number
  unit: LoadUnit
  dispatch: Dispatch<TemplateDraftAction>
}) {
  const { exerciseId: key, name, mode, sets } = exercise
  const limitHintId = useId()
  const atSetLimit = sets.length >= MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE
  return (
    <article className="editor-exercise" role="group" aria-label={name}>
      <div className="editor-exercise-heading">
        <div>
          <h3>{name}</h3>
          <p>{measurementModeLabel(mode)}</p>
        </div>
        <div className="editor-exercise-actions">
          <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => dispatch({ type: 'moveExercise', key, direction: -1 })}><span aria-hidden="true">↑</span></button>
          <button type="button" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => dispatch({ type: 'moveExercise', key, direction: 1 })}><span aria-hidden="true">↓</span></button>
          <button type="button" aria-label={`Remove ${name}`} onClick={() => dispatch({ type: 'removeExercise', key })}><span aria-hidden="true">×</span></button>
        </div>
      </div>

      {exercise.truncatedTargets && (
        <p className="catalog-error" role="alert">
          {name} has too many target sets. Only the first {MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE} are shown; saving removes the remaining sets.
        </p>
      )}
      {sets.map((set, setIndex) => (
        <fieldset className="editor-set" key={setIndex}>
          <legend className="sr-only">{`${name} — set ${setIndex + 1}`}</legend>
          <span className="editor-set-number" aria-hidden="true">{setIndex + 1}</span>
          {usesReps(mode) && <label>Reps<input inputMode="numeric" type="number" min="1" step="1" placeholder="Optional" value={set.reps} onChange={(event) => dispatch({ type: 'updateSet', key, index: setIndex, field: 'reps', value: event.target.value })} /></label>}
          {usesTime(mode) && <label>Duration (sec)<input inputMode="numeric" type="number" min="1" step="1" placeholder="Optional" value={set.durationSeconds} onChange={(event) => dispatch({ type: 'updateSet', key, index: setIndex, field: 'durationSeconds', value: event.target.value })} /></label>}
          {usesLoad(mode) && <label>Load ({unit})<input inputMode="decimal" type="number" step="any" placeholder="+ / −" value={set.load} onChange={(event) => dispatch({ type: 'updateSet', key, index: setIndex, field: 'load', value: event.target.value })} /></label>}
          {sets.length > 1 && <button type="button" className="editor-set-remove" aria-label={`Remove set ${setIndex + 1} of ${name}`} onClick={() => dispatch({ type: 'removeSet', key, index: setIndex })}><span aria-hidden="true">×</span></button>}
        </fieldset>
      ))}

      <div className="editor-exercise-footer">
        <button type="button" className="editor-add-set" aria-label={`Add set to ${name}`} disabled={atSetLimit} aria-describedby={atSetLimit ? limitHintId : undefined} onClick={() => dispatch({ type: 'addSet', key })}>+ Add set</button>
        {atSetLimit && <small id={limitHintId}>Limit of {MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE} target sets per exercise.</small>}
        <label className="editor-rest">Rest after each set (sec)
          <input inputMode="numeric" type="number" min="0" step="1" placeholder="Default" value={exercise.restSeconds} onChange={(event) => dispatch({ type: 'rest', key, value: event.target.value })} />
        </label>
      </div>
    </article>
  )
}

/** Full-page editor for creating (no `templateId`) or editing a template. It never starts a workout. */
export function TemplateEditor({ repository = workoutRepository, templateId, onSaved, onCancel }: {
  repository?: WorkoutRepository
  templateId?: string
  onSaved: (template: WorkoutTemplate) => void
  onCancel: () => void
}) {
  const { draft, dispatch, status, unit, folders, errors, saving, save, createFolder, folderError } = useTemplateEditor(repository, templateId, onSaved)
  const { prompt, dialog } = useConfirm()
  const [picking, setPicking] = useState(false)
  const nameInvalid = errors.some((message) => message.toLowerCase().includes('name'))

  async function newFolder() {
    const name = await prompt({ title: 'New folder', label: 'Folder name', confirmLabel: 'Create folder' })
    if (name !== null) await createFolder(name)
  }

  if (status === 'loading') return <section className="workout-view"><p className="catalog-empty" role="status">Loading template…</p></section>
  if (status !== 'ready') {
    return (
      <section className="workout-view" aria-labelledby="template-editor-title">
        <h1 id="template-editor-title" className="editor-title">Edit template<span aria-hidden="true">.</span></h1>
        <p className="catalog-error" role="alert">{status === 'missing' ? 'That template could not be found.' : 'Could not load this template. Please try again.'}</p>
        <button type="button" className="secondary-action" onClick={onCancel}>Back</button>
      </section>
    )
  }

  return (
    <section className="workout-view template-editor" aria-labelledby="template-editor-title">
      <p className="eyebrow">{templateId === undefined ? 'PLAN AHEAD' : 'YOUR ROUTINE'}</p>
      <h1 id="template-editor-title" className="editor-title">{templateId === undefined ? 'New template' : 'Edit template'}<span aria-hidden="true">.</span></h1>

      <form className="editor-form" noValidate onSubmit={(event) => { event.preventDefault(); void save() }}>
        <label className="form-label">Template name
          <input maxLength={80} value={draft.name} aria-invalid={nameInvalid || undefined} onChange={(event) => dispatch({ type: 'name', value: event.target.value })} placeholder="e.g. Push day" autoComplete="off" />
        </label>
        <div className="editor-folder-row">
          <label className="form-label">Folder
            <select value={draft.folderId ?? ''} onChange={(event) => dispatch({ type: 'folder', value: event.target.value })}>
              <option value="">No folder</option>
              {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
            </select>
          </label>
          <button type="button" className="secondary-action editor-new-folder" onClick={() => void newFolder()}>New folder</button>
        </div>
        {folderError && <p className="catalog-error editor-folder-error" role="alert">{folderError}</p>}

        <h2 className="editor-section-title">Exercises</h2>
        {draft.exercises.length === 0 && <p className="editor-empty">No exercises yet. Add movements to plan their target sets.</p>}
        {draft.exercises.map((exercise, index) => (
          <ExerciseEditor key={exercise.exerciseId} exercise={exercise} index={index} count={draft.exercises.length} unit={unit} dispatch={dispatch} />
        ))}
        <button type="button" className="secondary-action editor-add-exercises" onClick={() => setPicking(true)}>Add exercises</button>

        {errors.length > 0 && (
          <div className="catalog-error editor-errors" role="alert">
            <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
          </div>
        )}

        <div className="editor-actions">
          <button type="button" className="cancel-button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="save-button" disabled={saving}>Save template</button>
        </div>
      </form>

      {picking && (
        <ExercisePicker
          repository={repository}
          disabledExerciseIds={draft.exercises.map((exercise) => exercise.exerciseId)}
          onAdd={(exercises) => dispatch({ type: 'addExercises', exercises })}
          onClose={() => setPicking(false)}
        />
      )}
      {dialog}
    </section>
  )
}
