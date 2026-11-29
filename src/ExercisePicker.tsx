import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react'
import './picker.css'
import { bodyPartCategories, equipmentOptions } from './domain/starterExercises'
import type { Exercise } from './domain/types'
import { ExerciseForm } from './ExerciseForm'
import { PickerSearch } from './PickerSearch'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import { useFocusTrap } from './useFocusTrap'
import { useScrollLock } from './useScrollLock'

export interface ExercisePickerProps {
  /** Defaults to the shared `workoutRepository`. Non-archived exercises are loaded from it. */
  repository?: WorkoutRepository
  /** Dialog heading. Defaults to "Add exercises". */
  title?: string
  /** Exercises that are listed but cannot be selected; they are labelled "Added". */
  disabledExerciseIds?: string[]
  /** Called with the selected exercises in selection order. `onClose` is called right after. */
  onAdd: (exercises: Exercise[]) => void
  onClose: () => void
}

type LetterGroup = { letter: string; exercises: Exercise[] }

const OTHER = '#'

/** Lower-cases and strips diacritics so "epaule" finds "Épaule". */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

function letterOf(name: string): string {
  const first = normalize(name.trim()).charAt(0).toUpperCase()
  return /[A-Z]/.test(first) ? first : OTHER
}

function groupByLetter(exercises: Exercise[], descending: boolean): LetterGroup[] {
  const sorted = exercises
    .map((exercise) => ({ exercise, key: normalize(exercise.name.trim()) }))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }) || a.exercise.id.localeCompare(b.exercise.id))
    .map(({ exercise }) => exercise)
  const groups: LetterGroup[] = []
  for (const exercise of sorted) {
    const letter = letterOf(exercise.name)
    const group = groups.find((candidate) => candidate.letter === letter)
    if (group) group.exercises.push(exercise)
    else groups.push({ letter, exercises: [exercise] })
  }
  // Names starting with a digit or symbol collect under "#", after Z.
  groups.sort((a, b) => (a.letter === OTHER ? 1 : b.letter === OTHER ? -1 : a.letter.localeCompare(b.letter)))
  if (descending) {
    groups.reverse()
    for (const group of groups) group.exercises.reverse()
  }
  return groups
}

export function ExercisePicker({ repository = workoutRepository, title = 'Add exercises', disabledExerciseIds = [], onAdd, onClose }: ExercisePickerProps) {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [bodyPart, setBodyPart] = useState('')
  const [equipment, setEquipment] = useState('')
  const [descending, setDescending] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [creating, setCreating] = useState<{ name: string } | null>(null)

  const idBase = useId()
  const titleId = `${idBase}-title`
  const formTitleId = `${idBase}-new-title`
  const dialogRef = useRef<HTMLDivElement>(null)
  const newButtonRef = useRef<HTMLButtonElement>(null)
  const wasCreating = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  // Set when a press on a result row happened while the search field had focus.
  const keepSearchFocus = useRef(false)

  useScrollLock()

  const { onKeyDown } = useFocusTrap({
    containerRef: dialogRef,
    // While the New form is open, Escape backs out to the list instead of dismissing the picker.
    onEscape: () => (creating ? setCreating(null) : onClose()),
  })

  useEffect(() => {
    if (creating) wasCreating.current = true
    else if (wasCreating.current) {
      wasCreating.current = false
      newButtonRef.current?.focus()
    }
  }, [creating])

  const load = useCallback(async () => {
    try {
      setExercises(await repository.listExercises())
      setLoadError('')
    } catch {
      setLoadError('Could not load your exercises. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [repository])

  useEffect(() => {
    void load()
  }, [load])

  const disabledIds = useMemo(() => new Set(disabledExerciseIds), [disabledExerciseIds])

  const bodyPartOptions = useMemo(() => {
    const known = new Set<string>(bodyPartCategories)
    const custom = new Set(exercises.flatMap((exercise) => (exercise.category && !known.has(exercise.category) ? [exercise.category] : [])))
    return [...bodyPartCategories, ...[...custom].sort((a, b) => a.localeCompare(b))]
  }, [exercises])

  const groups = useMemo(() => {
    const needle = normalize(query.trim())
    const matches = exercises.filter((exercise) => {
      if (bodyPart && exercise.category !== bodyPart) return false
      if (equipment && exercise.equipment !== equipment) return false
      if (!needle) return true
      return [exercise.name, exercise.category, exercise.equipment].some((value) => value && normalize(value).includes(needle))
    })
    return groupByLetter(matches, descending)
  }, [bodyPart, descending, equipment, exercises, query])

  const resultCount = groups.reduce((total, group) => total + group.exercises.length, 0)
  const selected = selectedIds.flatMap((id) => exercises.find((exercise) => exercise.id === id) ?? [])
  const trimmedQuery = query.trim()
  const sectionId = (letter: string) => `${idBase}-section-${letter === OTHER ? 'other' : letter}`

  function toggle(exercise: Exercise) {
    if (disabledIds.has(exercise.id)) return
    // A row press must not close the iOS keyboard: put focus back if the browser moved it.
    if (keepSearchFocus.current) {
      keepSearchFocus.current = false
      searchRef.current?.focus()
    }
    setSelectedIds((current) => (current.includes(exercise.id) ? current.filter((id) => id !== exercise.id) : [...current, exercise.id]))
  }

  /** While the search field is focused, a press on a result row must not blur it (that closes the keyboard). */
  function holdSearchFocus(event: MouseEvent<HTMLLabelElement>, disabled: boolean) {
    if (disabled || document.activeElement !== searchRef.current) return
    keepSearchFocus.current = true
    event.preventDefault()
  }

  function jumpTo(event: MouseEvent<HTMLAnchorElement>, letter: string) {
    event.preventDefault()
    const heading = document.getElementById(sectionId(letter))
    if (!heading) return
    heading.focus({ preventScroll: true })
    heading.scrollIntoView?.({ block: 'start' })
  }

  async function handleCreated(exercise: Exercise) {
    setQuery('')
    setBodyPart('')
    setEquipment('')
    setExercises((current) => [...current.filter((item) => item.id !== exercise.id), exercise])
    setSelectedIds((current) => (current.includes(exercise.id) ? current : [...current, exercise.id]))
    setCreating(null)
    await load()
  }

  function add() {
    onAdd(selected)
    onClose()
  }

  return (
    <div className="picker-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={creating ? formTitleId : titleId}
        onKeyDown={(event) => {
          keepSearchFocus.current = false // a key press means the next toggle is not a pointer press
          onKeyDown(event)
        }}
      >
        {creating ? (
          <>
            <header className="picker-header">
              <h2 id={formTitleId} className="picker-title">New exercise</h2>
            </header>
            <div className="picker-form">
              <ExerciseForm
                repository={repository}
                initialName={creating.name}
                onSaved={handleCreated}
                onCancel={() => setCreating(null)}
              />
            </div>
          </>
        ) : (
          <>
            <header className="picker-header">
              <button type="button" className="picker-close" aria-label="Close" onClick={onClose}><span aria-hidden="true">×</span></button>
              <h2 id={titleId} className="picker-title">{title}</h2>
              <button ref={newButtonRef} type="button" className="picker-button" onClick={() => setCreating({ name: '' })}>New</button>
              <button type="button" className="picker-button picker-add" disabled={selected.length === 0} onClick={add}>
                {selected.length > 0 ? `Add (${selected.length})` : 'Add'}
              </button>
            </header>

            <div className="picker-controls">
              <PickerSearch value={query} onChange={setQuery} inputRef={searchRef} />
              <div className="picker-filters">
                <select value={bodyPart} onChange={(event) => setBodyPart(event.target.value)} aria-label="Body part">
                  <option value="">Any body part</option>
                  {bodyPartOptions.map((option) => <option value={option} key={option}>{option}</option>)}
                </select>
                <select value={equipment} onChange={(event) => setEquipment(event.target.value)} aria-label="Equipment">
                  <option value="">Any equipment</option>
                  {equipmentOptions.map((option) => <option value={option} key={option}>{option}</option>)}
                </select>
              </div>
              <div className="picker-toolbar">
                <button type="button" className="picker-sort" aria-pressed={descending} onClick={() => setDescending((value) => !value)}>
                  {descending ? 'Sort A to Z' : 'Sort Z to A'}
                </button>
                {groups.length > 0 && (
                  <nav className="picker-index" aria-label="Jump to letter">
                    {groups.map(({ letter }) => (
                      <a key={letter} href={`#${sectionId(letter)}`} onClick={(event) => jumpTo(event, letter)}>{letter}</a>
                    ))}
                  </nav>
                )}
              </div>
            </div>

            <div className="picker-results">
              {loadError && <p className="picker-message picker-error" role="alert">{loadError}</p>}
              {loading ? (
                <p className="picker-message" role="status">Loading exercises…</p>
              ) : (
                <>
                  <p className="sr-only" role="status">{resultCount === 1 ? '1 result' : `${resultCount} results`}</p>
                  {resultCount === 0 && !loadError && (
                    <div className="picker-empty">
                      <p className="picker-empty-title">{exercises.length === 0 ? 'No exercises yet' : 'No exercises match'}</p>
                      {trimmedQuery && (
                        <button type="button" className="picker-button picker-create" onClick={() => setCreating({ name: trimmedQuery })}>
                          Create “{trimmedQuery}”
                        </button>
                      )}
                    </div>
                  )}
                  {groups.map(({ letter, exercises: items }) => (
                    <section className="picker-section" key={letter} aria-labelledby={sectionId(letter)}>
                      <h3 id={sectionId(letter)} tabIndex={-1}>{letter}</h3>
                      <ul>
                        {items.map((exercise) => {
                          const added = disabledIds.has(exercise.id)
                          const meta = [exercise.category, exercise.equipment].filter(Boolean).join(' · ')
                          const nameId = `${idBase}-name-${exercise.id}`
                          const metaId = `${idBase}-meta-${exercise.id}`
                          const addedId = `${idBase}-added-${exercise.id}`
                          const describedBy = [meta && metaId, added && addedId].filter(Boolean).join(' ') || undefined
                          const checked = !added && selectedIds.includes(exercise.id)
                          return (
                            <li key={exercise.id}>
                              <label onMouseDown={(event) => holdSearchFocus(event, added)} className={`picker-row${checked ? ' is-selected' : ''}${added ? ' is-added' : ''}`}>
                                <input type="checkbox" checked={checked} disabled={added} onChange={() => toggle(exercise)} aria-labelledby={nameId} aria-describedby={describedBy} />
                                <span className="picker-row-copy">
                                  <span id={nameId} className="picker-row-name">{exercise.name}</span>
                                  {meta && <span id={metaId} className="picker-row-meta">{meta}</span>}
                                </span>
                                {added && <span id={addedId} className="picker-row-added">Added</span>}
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  ))}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
