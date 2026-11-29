import { useId, useState } from 'react'
import type { TemplateSummary } from './domain/types'
import { MenuButton, type MenuItem } from './MenuButton'
import { TemplateCard, type TemplateCardActions } from './TemplateCard'

/** A collapsible group of template cards: a folder, or the unfiled "My templates" group. */
export function TemplateFolderSection({ title, listLabel, items, now, cardActions, menu }: {
  title: string
  listLabel: string
  items: TemplateSummary[]
  now: Date
  cardActions: TemplateCardActions
  /** The folder's "…" menu. Omitted for the unfiled group. */
  menu?: { label: string; items: MenuItem[] }
}) {
  const [expanded, setExpanded] = useState(true)
  const listId = useId()
  return (
    <section className="template-folder">
      <div className="template-folder-header">
        <button type="button" className="template-folder-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded((value) => !value)}>
          <span className="template-folder-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
          {`${title} (${items.length})`}
        </button>
        {menu && <MenuButton label={menu.label} items={menu.items} />}
      </div>
      <div id={listId} hidden={!expanded}>
        {expanded && (items.length === 0
          ? <p className="template-folder-empty">No templates in this folder.</p>
          : <ul className="template-grid" aria-label={listLabel}>
            {items.map((summary) => <TemplateCard key={summary.template.id} summary={summary} now={now} actions={cardActions} />)}
          </ul>)}
      </div>
    </section>
  )
}
