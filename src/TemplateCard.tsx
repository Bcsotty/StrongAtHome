import { useId } from 'react'
import type { TemplateSummary } from './domain/types'
import { MenuButton } from './MenuButton'
import { formatLastPerformed } from './relativeTime'
import { templateExerciseSummary } from './templateFormat'

export interface TemplateCardActions {
  onOpen: (summary: TemplateSummary) => void
  onEdit: (summary: TemplateSummary) => void
  onDuplicate: (summary: TemplateSummary) => void
  onMove: (summary: TemplateSummary) => void
  onDelete: (summary: TemplateSummary) => void
}

/**
 * One template in the grid. The name button stretches over the whole card (so the card is one big tap
 * target named by the template), while the summary and last-performed text describe it. The "…" menu
 * sits above that overlay so opening it never opens the preview.
 * `data-template-id` lets `useTemplateDrag` find the card a long-press started on; `lifted` dims the card that is being dragged.
 */
export function TemplateCard({ summary, now, actions, lifted = false }: { summary: TemplateSummary; now: Date; actions: TemplateCardActions; lifted?: boolean }) {
  const { template, lastPerformedAt } = summary
  const descriptionId = useId()
  const lastId = useId()
  return (
    <li className="template-card" data-template-id={template.id} data-lifted={lifted || undefined}>
      <button type="button" className="template-card-open" aria-describedby={`${descriptionId} ${lastId}`} onClick={() => actions.onOpen(summary)}>
        {template.name}
      </button>
      <div className="template-card-menu">
        <MenuButton
          label={`Actions for ${template.name}`}
          items={[
            { label: 'Edit', onSelect: () => actions.onEdit(summary) },
            { label: 'Duplicate', onSelect: () => actions.onDuplicate(summary) },
            { label: 'Move to folder', onSelect: () => actions.onMove(summary) },
            { label: 'Delete', onSelect: () => actions.onDelete(summary), destructive: true },
          ]}
        />
      </div>
      <p id={descriptionId} className="template-card-summary">{templateExerciseSummary(template)}</p>
      <p id={lastId} className="template-card-last">{`Last performed: ${formatLastPerformed(lastPerformedAt, now)}`}</p>
    </li>
  )
}
