import { useState, type FormEvent } from 'react'
import { createId, nowIso } from './domain/ids'
import { bodyPartCategories, equipmentOptions } from './domain/starterExercises'
import type { Equipment, Exercise, MeasurementMode } from './domain/types'
import { validateExercise } from './domain/validation'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

export const measurementOptions: { value: MeasurementMode; label: string; detail: string }[] = [
  { value: 'reps', label: 'Reps', detail: 'Count repetitions' },
  { value: 'time', label: 'Time', detail: 'Record seconds' },
  { value: 'reps-load', label: 'Reps + load', detail: 'Repetitions with optional weight or assistance' },
  { value: 'time-load', label: 'Time + load', detail: 'Duration with optional weight or assistance' },
]

export function getModeLabel(mode: MeasurementMode): string {
  return measurementOptions.find((option) => option.value === mode)?.label ?? 'Reps'
}

export interface ExerciseFormProps {
  /** Defaults to the shared `workoutRepository`. */
  repository?: WorkoutRepository
  /** When set, the form edits this exercise; otherwise it creates a new one. */
  exercise?: Exercise | null
  /** Prefills the name when creating. Ignored when editing. */
  initialName?: string
  /** Called after the exercise was validated and saved. The parent decides what closes or refreshes. */
  onSaved: (exercise: Exercise) => void | Promise<void>
  onCancel: () => void
  /** When editing, shows an Archive/Restore button that calls this with the exercise being edited. */
  onToggleArchived?: (exercise: Exercise) => void
}

/** Create/edit form for an exercise. Validates and saves through the repository. */
export function ExerciseForm({ repository = workoutRepository, exercise = null, initialName = '', onSaved, onCancel, onToggleArchived }: ExerciseFormProps) {
  const [name, setName] = useState(exercise?.name ?? initialName)
  const [notes, setNotes] = useState(exercise?.notes ?? '')
  const [category, setCategory] = useState(exercise?.category ?? '')
  const [equipment, setEquipment] = useState<Equipment | ''>(exercise?.equipment ?? '')
  const [measurementMode, setMeasurementMode] = useState<MeasurementMode>(exercise?.measurementMode ?? 'reps')
  const [errors, setErrors] = useState<string[]>([])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const timestamp = nowIso()
    const next: Exercise = {
      id: exercise?.id ?? createId(),
      name: name.trim(),
      notes: notes.trim() || undefined,
      category: category.trim() || undefined,
      equipment: equipment || undefined,
      measurementMode,
      archived: exercise?.archived ?? false,
      createdAt: exercise?.createdAt ?? timestamp,
      updatedAt: timestamp,
    }
    const validationErrors = validateExercise(next)
    if (validationErrors.length) {
      setErrors(validationErrors)
      return
    }
    try {
      await repository.saveExercise(next)
    } catch {
      setErrors(['Could not save this exercise. Your existing records have not been changed.'])
      return
    }
    await onSaved(next)
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <label className="form-label">Exercise name <span aria-hidden="true">*</span>
        <input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Goblet squat" aria-invalid={errors.length > 0 && !name.trim()} />
      </label>
      <fieldset className="mode-fieldset">
        <legend>How do you measure it?</legend>
        <div className="mode-options">
          {measurementOptions.map((option) => (
            <label className={`mode-option${measurementMode === option.value ? ' selected' : ''}`} key={option.value}>
              <input type="radio" name="measurementMode" value={option.value} checked={measurementMode === option.value} onChange={() => setMeasurementMode(option.value)} />
              <strong>{option.label}</strong><span>{option.detail}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="form-hint">For load options, positive is extra weight and negative is assistance. You can leave load blank when none is recorded.</p>
      <div className="form-row">
        <label className="form-label">Body part <span className="optional-label">Optional</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Body part">
            <option value="">Not specified</option>
            {category && !bodyPartCategories.includes(category as typeof bodyPartCategories[number]) && (
              <option value={category}>Existing category: {category}</option>
            )}
            {bodyPartCategories.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </label>
        <label className="form-label">Equipment <span className="optional-label">Optional</span>
          <select value={equipment} onChange={(event) => setEquipment(event.target.value as Equipment | '')} aria-label="Equipment">
            <option value="">Not specified</option>
            {equipmentOptions.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </label>
      </div>
      <label className="form-label">Notes <span className="optional-label">Optional</span>
        <textarea rows={3} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything useful to remember" />
      </label>
      {errors.length > 0 && <div className="form-errors" role="alert"><strong>Check this before saving</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
      <div className="modal-actions">
        {exercise && onToggleArchived && <button type="button" className="archive-modal-button" onClick={() => onToggleArchived(exercise)}>{exercise.archived ? 'Restore exercise' : 'Archive exercise'}</button>}
        <button type="button" className="cancel-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="save-button">Save exercise</button>
      </div>
    </form>
  )
}
