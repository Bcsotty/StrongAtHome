import { useEffect, useMemo, useState } from 'react'
import { nowIso } from './domain/ids'
import { bodyPartCategories } from './domain/starterExercises'
import type { Exercise, LoadUnit } from './domain/types'
import { formatLoad, toKilograms } from './domain/units'
import { ExerciseForm, getModeLabel } from './ExerciseForm'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

export function ExerciseCatalog({ repository = workoutRepository }: { repository?: WorkoutRepository }) {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [loadUnit, setLoadUnit] = useState<LoadUnit>('kg')
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Exercise | null>(null)
  const [formOpen, setFormOpen] = useState(false)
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
    setFormOpen(true)
  }

  function openEditForm(exercise: Exercise) {
    setEditing(exercise)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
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
            <ExerciseForm
              key={editing?.id ?? 'new'}
              repository={repository}
              exercise={editing}
              onSaved={async () => { closeForm(); await refresh() }}
              onCancel={closeForm}
              onToggleArchived={(exercise) => { void toggleArchived(exercise); closeForm() }}
            />
          </section>
        </div>
      )}
    </section>
  )
}
