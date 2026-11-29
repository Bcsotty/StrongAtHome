import { useId, useState } from 'react'
import type { TemplateSummary } from './domain/types'
import { MenuButton, type MenuItem } from './MenuButton'
import { TemplateCard, type TemplateCardActions } from './TemplateCard'
import { UNFILED_DROP_KEY, type DropState } from './templateDrag'

/** Visible (not colour-only) wording shown on a section while a card is being dragged. */
const DROP_CUES: Partial<Record<DropState, string>> = { available: 'Drop here', target: 'Release to move here' }

/**
 * A collapsible group of template cards: a folder, or the unfiled "My templates" group.
 * The whole section (header, grid, and a collapsed folder's header) is a drop target for dragged cards:
 * `dropKey` is its `data-drop-folder-id` (empty for the unfiled group) and `dropState` styles it during a drag.
 */
export function TemplateFolderSection({ title, listLabel, items, now, cardActions, menu, dropKey, dropState = 'idle', liftedTemplateId }: {
  title: string
  listLabel: string
  items: TemplateSummary[]
  now: Date
  cardActions: TemplateCardActions
  /** The folder's "…" menu. Omitted for the unfiled group. */
  menu?: { label: string; items: MenuItem[] }
  dropKey: string
  dropState?: DropState
  /** The template currently being dragged, so its card can be dimmed. */
  liftedTemplateId?: string
}) {
  const [expanded, setExpanded] = useState(true)
  const listId = useId()
  const cue = DROP_CUES[dropState]
  const emptyText = dropKey === UNFILED_DROP_KEY ? 'No templates outside folders.' : 'No templates in this folder.'
  return (
    <section className="template-folder" data-drop-folder-id={dropKey} data-drop-state={dropState}>
      <div className="template-folder-header">
        <button type="button" className="template-folder-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded((value) => !value)}>
          <span className="template-folder-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
          {`${title} (${items.length})`}
        </button>
        {cue && <span className="template-folder-cue" aria-hidden="true">{cue}</span>}
        {menu && <MenuButton label={menu.label} items={menu.items} />}
      </div>
      <div id={listId} hidden={!expanded}>
        {expanded && (items.length === 0
          ? <p className="template-folder-empty">{emptyText}</p>
          : <ul className="template-grid" aria-label={listLabel}>
            {items.map((summary) => <TemplateCard key={summary.template.id} summary={summary} now={now} actions={cardActions} lifted={summary.template.id === liftedTemplateId} />)}
          </ul>)}
      </div>
    </section>
  )
}
