import { useId, useRef, type ReactNode } from 'react'
import { useFocusTrap } from './useFocusTrap'
import { useScrollLock } from './useScrollLock'

/**
 * Modal bottom sheet: a dialog named by `title`, with a Close button, an optional header `action`
 * and an optional pinned `footer`. Render it inside `<main class="app-shell">` so the theme applies.
 * Focus moves in on mount and returns to the opener on unmount (see useFocusTrap).
 */
export function Sheet({ title, action, footer, onClose, children }: {
  title: string
  action?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const { onKeyDown } = useFocusTrap({ containerRef: dialogRef, onEscape: onClose })
  useScrollLock()

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={dialogRef} className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <header className="sheet-header">
          <button type="button" className="sheet-close" aria-label="Close" onClick={onClose}><span aria-hidden="true">×</span></button>
          <h2 id={titleId} className="sheet-title">{title}</h2>
          {action}
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-footer">{footer}</footer>}
      </div>
    </div>
  )
}
