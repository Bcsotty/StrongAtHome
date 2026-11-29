import { useState } from 'react'
import type { TemplateSummary } from './domain/types'
import { measurementModeLabel } from './measurement'
import { formatLastPerformed } from './relativeTime'
import { Sheet } from './Sheet'

/** Read-only preview of a template, opened by tapping its card. Starts it, or resumes the active workout. */
export function TemplatePreview({ summary, now, categories, hasActiveWorkout, onStart, onResume, onEdit, onClose }: {
  summary: TemplateSummary
  now: Date
  /** Catalog category by exercise ID. */
  categories: Map<string, string>
  hasActiveWorkout: boolean
  onStart: () => Promise<void>
  onResume: () => void
  onEdit: () => void
  onClose: () => void
}) {
  const { template, lastPerformedAt } = summary
  const [starting, setStarting] = useState(false)

  async function start() {
    setStarting(true)
    await onStart()
    setStarting(false)
  }

  return (
    <Sheet
      title={template.name}
      onClose={onClose}
      action={<button type="button" className="sheet-action" onClick={onEdit}>Edit</button>}
      footer={hasActiveWorkout ? (
        <>
          <p className="preview-note">Another workout is already in progress. Resume it before starting this template.</p>
          <button type="button" className="sheet-primary" onClick={onResume}>Resume current workout</button>
        </>
      ) : (
        <button type="button" className="sheet-primary" disabled={starting} onClick={() => void start()}>Start workout</button>
      )}
    >
      <p className="preview-last">{`Last performed: ${formatLastPerformed(lastPerformedAt, now)}`}</p>
      <ul className="preview-list" aria-label="Exercises">
        {template.exercises.map((exercise) => (
          <li className="preview-row" key={exercise.id}>
            <span className="preview-row-name">{`${exercise.targetSets.length} × ${exercise.exerciseNameSnapshot}`}</span>
            <span className="preview-row-meta">{categories.get(exercise.exerciseId) ?? measurementModeLabel(exercise.measurementModeSnapshot)}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
