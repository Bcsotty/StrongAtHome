import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createId, nowIso } from './domain/ids'
import { bodyPartCategories, equipmentOptions } from './domain/starterExercises'
import type { Equipment, Exercise, LoadUnit, MeasurementMode } from './domain/types'
import { formatLoad, toKilograms } from './domain/units'
import { validateExercise } from './domain/validation'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

const measurementOptions: { value: MeasurementMode; label: string; detail: string }[] = [
  { value: 'reps', label: 'Reps', detail: 'Count repetitions' },
  { value: 'time', label: 'Time', detail: 'Record seconds' },
  { value: 'reps-load', label: 'Reps + load', detail: 'Repetitions with optional weight or assistance' },
  { value: 'time-load', label: 'Time + load', detail: 'Duration with optional weight or assistance' },
]

type ExerciseFormValues = {
  name: string
  notes: string
  category: string
  equipment: Equipment | ''
  measurementMode: MeasurementMode
}

const emptyForm: ExerciseFormValues = {
  name: '',
  notes: '',
  category: '',
  equipment: '',
  measurementMode: 'reps',
}

function getModeLabel(mode: MeasurementMode): string {
  return measurementOptions.find((option) => option.value === mode)?.label ?? 'Reps'
}

export function ExerciseCatalog({ repository = workoutRepository }: { repository?: WorkoutRepository }) {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [loadUnit, setLoadUnit] = useState<LoadUnit>('kg')
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Exercise | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<ExerciseFormValues>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  async function refresh() {
    try {
      await repository.ensureStarterExercises()
      const [items, preferences] = await Promise.all([
        repository.listExercises(true),
        repository.getPreferences(),
      ])
      setExercises(items)
      setLoadUnit(preferences.loadUnit)
      setLoadError('')
    } catch {
      setLoadError('Could not load your exercises. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [repository])

  const visibleExercises = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return exercises.filter((exercise) => {
      if (!showArchived && exercise.archived) return false
      if (categoryFilter && exercise.category !== categoryFilter) return false
      if (!normalizedQuery) return true
      return [exercise.name, exercise.category, exercise.equipment, exercise.notes]
        .some((value) => value?.toLocaleLowerCase().includes(normalizedQuery))
    })
  }, [categoryFilter, exercises, query, showArchived])

  function openCreateForm() {
    setEditing(null)
    setForm(emptyForm)
    setErrors([])
    setFormOpen(true)
  }

  function openEditForm(exercise: Exercise) {
    setEditing(exercise)
    setForm({
      name: exercise.name,
      notes: exercise.notes ?? '',
      category: exercise.category ?? '',
      equipment: exercise.equipment ?? '',
      measurementMode: exercise.measurementMode,
    })
    setErrors([])
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
    setErrors([])
  }

  async function saveExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const timestamp = nowIso()
    const exercise: Exercise = {
      id: editing?.id ?? createId(),
      name: form.name.trim(),
      notes: form.notes.trim() || undefined,
      category: form.category.trim() || undefined,
      equipment: form.equipment || undefined,
      measurementMode: form.measurementMode,
      archived: editing?.archived ?? false,
      createdAt: editing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    }
    const validationErrors = validateExercise(exercise)
    if (validationErrors.length) {
      setErrors(validationErrors)
      return
    }
    try {
      await repository.saveExercise(exercise)
      closeForm()
      await refresh()
    } catch {
      setErrors(['Could not save this exercise. Your existing records have not been changed.'])
    }
  }

  async function toggleArchived(exercise: Exercise) {
    try {
      await repository.saveExercise({ ...exercise, archived: !exercise.archived, updatedAt: nowIso() })
      await refresh()
    } catch {
      setLoadError('Could not update this exercise. Please try again.')
    }
  }

  async function changeLoadUnit(unit: LoadUnit) {
    try {
      await repository.saveLoadUnit(unit)
      setLoadUnit(unit)
    } catch {
      setLoadError('Could not save your load unit preference.')
    }
  }

  return (
    <section className="catalog-view" aria-labelledby="catalog-title">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">YOUR MOVEMENT LIBRARY</p>
          <h1 id="catalog-title">Exercises<span>.</span></h1>
        </div>
        <button className="add-exercise-button" type="button" onClick={openCreateForm} aria-label="Add exercise">＋</button>
      </div>

      <p className="catalog-intro">Make your own library of movements. Your choices stay on this device.</p>

      <label className="search-field">
        <span aria-hidden="true">⌕</span>
        <span className="sr-only">Search exercises</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your exercises" type="search" />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>×</button>}
      </label>

      <div className="catalog-tools">
        <label className="unit-selector">
          <span>Body part</span>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} aria-label="Filter by body part">
            <option value="">All</option>
            {bodyPartCategories.map((category) => <option value={category} key={category}>{category}</option>)}
          </select>
        </label>
        <label className="archived-toggle">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Show archived
        </label>
        <label className="unit-selector">
          <span>Load unit</span>
          <select value={loadUnit} onChange={(event) => void changeLoadUnit(event.target.value as LoadUnit)} aria-label="Preferred load unit">
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </label>
      </div>

      {loadError && <p className="catalog-error" role="alert">{loadError}</p>}
      {loading ? <p className="catalog-empty">Loading your exercise library…</p> : visibleExercises.length === 0 ? (
        <div className="catalog-empty-state">
          <span className="empty-glyph" aria-hidden="true">✳</span>
          <h2>{query || categoryFilter ? 'No matches just yet' : showArchived ? 'Nothing in this view' : 'Start with one movement'}</h2>
          <p>{query || categoryFilter ? 'Try another search or choose a different body part.' : 'Add an exercise you do often. You can refine it as you go.'}</p>
          {!query && !categoryFilter && !showArchived && <button type="button" className="secondary-action" onClick={openCreateForm}>Add your first exercise</button>}
        </div>
      ) : (
        <ul className="exercise-list" aria-label="Exercises">
          {visibleExercises.map((exercise) => (
            <li className={`exercise-card${exercise.archived ? ' is-archived' : ''}`} key={exercise.id}>
              <div className="exercise-card-top">
                <div className="exercise-monogram" aria-hidden="true">{exercise.name.slice(0, 1).toUpperCase()}</div>
                <div className="exercise-card-copy">
                  <h2>{exercise.name}</h2>
                  <p>{[exercise.category, exercise.equipment].filter(Boolean).join(' · ') || getModeLabel(exercise.measurementMode)}</p>
                </div>
                <button className="text-action" type="button" onClick={() => openEditForm(exercise)}>Edit</button>
              </div>
              <div className="exercise-card-bottom">
                <span className="mode-badge">{getModeLabel(exercise.measurementMode)}</span>
                {exercise.measurementMode.endsWith('-load') && (
                  <span className="load-hint">{formatLoad(toKilograms(-10, loadUnit), loadUnit)} assistance · + weight</span>
                )}
                {exercise.archived && <span className="archived-label">Archived</span>}
                <button className="archive-action" type="button" onClick={() => void toggleArchived(exercise)}>
                  {exercise.archived ? 'Restore' : 'Archive'}
                </button>
              </div>
              {exercise.notes && <p className="exercise-notes">{exercise.notes}</p>}
            </li>
          ))}
        </ul>
      )}

      <aside className="load-explainer">
        <span className="explainer-icon" aria-hidden="true">±</span>
        <p><strong>Load adjustments</strong><br />Positive values mean extra weight. Negative values mean assistance. Blank means no adjustment was recorded.</p>
      </aside>

      {formOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm() }}>
          <section className="exercise-modal" role="dialog" aria-modal="true" aria-labelledby="exercise-form-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{editing ? 'REFINE YOUR LIBRARY' : 'ADD TO YOUR LIBRARY'}</p>
                <h2 id="exercise-form-title">{editing ? 'Edit exercise' : 'New exercise'}</h2>
              </div>
              <button type="button" className="modal-close" aria-label="Close exercise form" onClick={closeForm}>×</button>
            </div>
            <form onSubmit={(event) => void saveExercise(event)} noValidate>
              <label className="form-label">Exercise name <span aria-hidden="true">*</span>
                <input autoFocus required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Goblet squat" aria-invalid={errors.length > 0 && !form.name.trim()} />
              </label>
              <fieldset className="mode-fieldset">
                <legend>How do you measure it?</legend>
                <div className="mode-options">
                  {measurementOptions.map((option) => (
                    <label className={`mode-option${form.measurementMode === option.value ? ' selected' : ''}`} key={option.value}>
                      <input type="radio" name="measurementMode" value={option.value} checked={form.measurementMode === option.value} onChange={() => setForm({ ...form, measurementMode: option.value })} />
                      <strong>{option.label}</strong><span>{option.detail}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="form-hint">For load options, positive is extra weight and negative is assistance. You can leave load blank when none is recorded.</p>
              <div className="form-row">
                <label className="form-label">Body part <span className="optional-label">Optional</span>
                  <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} aria-label="Body part">
                    <option value="">Not specified</option>
                    {form.category && !bodyPartCategories.includes(form.category as typeof bodyPartCategories[number]) && (
                      <option value={form.category}>Existing category: {form.category}</option>
                    )}
                    {bodyPartCategories.map((category) => <option value={category} key={category}>{category}</option>)}
                  </select>
                </label>
                <label className="form-label">Equipment <span className="optional-label">Optional</span>
                  <select value={form.equipment} onChange={(event) => setForm({ ...form, equipment: event.target.value as Equipment | '' })} aria-label="Equipment">
                    <option value="">Not specified</option>
                    {equipmentOptions.map((option) => <option value={option} key={option}>{option}</option>)}
                  </select>
                </label>
              </div>
              <label className="form-label">Notes <span className="optional-label">Optional</span>
                <textarea rows={3} maxLength={500} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Anything useful to remember" />
              </label>
              {errors.length > 0 && <div className="form-errors" role="alert"><strong>Check this before saving</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
              <div className="modal-actions">
                {editing && <button type="button" className="archive-modal-button" onClick={() => { void toggleArchived(editing); closeForm() }}>{editing.archived ? 'Restore exercise' : 'Archive exercise'}</button>}
                <button type="button" className="cancel-button" onClick={closeForm}>Cancel</button>
                <button type="submit" className="save-button">Save exercise</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
