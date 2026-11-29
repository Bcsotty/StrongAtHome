import type { TemplateDragState } from './useTemplateDrag'

/** The floating copy of a lifted template card that follows the pointer. Purely visual, so hidden from assistive tech. */
export function TemplateDragGhost({ drag, name, summary }: { drag: TemplateDragState; name: string; summary: string }) {
  return (
    <div
      className="template-drag-ghost"
      aria-hidden="true"
      data-drag-ghost=""
      style={{ width: drag.width, height: drag.height, transform: `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px)` }}
    >
      <strong className="template-drag-ghost-name">{name}</strong>
      <span className="template-drag-ghost-summary">{summary}</span>
    </div>
  )
}
