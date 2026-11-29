import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  onSelect: () => void
  destructive?: boolean
}

/**
 * A "…" button that opens a small menu of actions (WAI-ARIA menu button pattern).
 * `label` must be distinct per owner (e.g. "Actions for Push day") so screen readers can tell menus apart.
 * Escape closes it and returns focus to the button; so do choosing an item and a second press.
 */
export function MenuButton({ label, items, triggerContent, triggerClassName }: { label: string; items: MenuItem[]; triggerContent?: ReactNode; triggerClassName?: string }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const closeOnOutsidePress = (event: Event) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress)
  }, [open])

  function close() {
    setOpen(false)
    triggerRef.current?.focus()
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLElement>) {
    const entries = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const current = entries.indexOf(document.activeElement as HTMLElement)
    const focusAt = (index: number) => {
      event.preventDefault()
      entries[(index + entries.length) % entries.length]?.focus()
    }
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        close()
        break
      case 'ArrowDown': focusAt(current + 1); break
      case 'ArrowUp': focusAt(current - 1); break
      case 'Home': focusAt(0); break
      case 'End': focusAt(entries.length - 1); break
      case 'Tab':
        // Let focus continue from the button instead of being lost when the menu unmounts.
        triggerRef.current?.focus()
        setOpen(false)
        break
    }
  }

  return (
    <div className="menu-button" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName ? `menu-trigger ${triggerClassName}` : 'menu-trigger'}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">{triggerContent ?? '…'}</span>
      </button>
      {open && (
        <div id={menuId} className="menu-list" role="menu" aria-label={label} onKeyDown={onMenuKeyDown}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`menu-item${item.destructive ? ' is-destructive' : ''}`}
              onClick={() => { close(); item.onSelect() }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
