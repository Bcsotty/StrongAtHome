import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'

/** Width of the revealed Delete action. */
const ACTION_WIDTH = 88
/** Releasing a drag further left than this snaps the action open; otherwise it closes. */
const OPEN_SNAP = ACTION_WIDTH / 2
/** Releasing a drag further left than this counts as a full swipe and deletes. */
const FULL_SWIPE = ACTION_WIDTH * 2
/** Movement needed before a gesture is classified as horizontal or vertical. */
const SLOP = 8
const MAX_DRAG = 400

interface Gesture {
  pointerId: number
  startX: number
  startY: number
  baseOffset: number
  horizontal: boolean
}

export interface SwipeToDeleteProps {
  /** Accessible name of the Delete button, e.g. "Delete set 2 of Bench Press". */
  label: string
  onDelete: () => void
  children: ReactNode
  disabled?: boolean
}

/**
 * Swipe the content left to reveal a red Delete action; a full swipe or a tap on Delete calls `onDelete`.
 * Vertical scrolling is never hijacked (`touch-action: pan-y`). The hidden action is inert until revealed.
 */
export function SwipeToDelete({ label, onDelete, children, disabled = false }: SwipeToDeleteProps) {
  const [open, setOpen] = useState(false)
  const [drag, setDrag] = useState<number>()
  const rootRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const swallowClick = useRef(false)

  useEffect(() => {
    if (!open) return
    const closeOnOutsidePress = (event: Event) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress)
  }, [open])

  if (disabled) return <>{children}</>

  const offset = drag ?? (open ? -ACTION_WIDTH : 0)

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, baseOffset: open ? -ACTION_WIDTH : 0, horizontal: false }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.horizontal) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) { gesture.current = null; return }
      if (Math.abs(dx) <= SLOP) return
      current.horizontal = true
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    setDrag(Math.min(0, Math.max(-MAX_DRAG, current.baseOffset + dx)))
  }

  function endGesture(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    gesture.current = null
    if (!current.horizontal) return
    const final = drag ?? current.baseOffset
    setDrag(undefined)
    swallowClick.current = true
    setTimeout(() => { swallowClick.current = false }, 0)
    if (cancelled) { setOpen(final < -OPEN_SNAP); return }
    if (final <= -FULL_SWIPE) {
      setOpen(false)
      onDelete()
    } else {
      setOpen(final < -OPEN_SNAP)
    }
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!swallowClick.current && !open) return
    event.preventDefault()
    event.stopPropagation()
    if (!swallowClick.current) setOpen(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false) }
  }

  return (
    <div className="swipe-row" ref={rootRef} onKeyDown={onKeyDown}>
      <div className={`swipe-action${open || offset !== 0 ? ' is-revealed' : ''}`} style={{ width: Math.max(ACTION_WIDTH, -offset) }} inert={!open} aria-hidden={!open}>
        <button
          type="button"
          className="swipe-delete"
          aria-label={label}
          tabIndex={open ? 0 : -1}
          onClick={() => { setOpen(false); onDelete() }}
        >
          Delete
        </button>
      </div>
      <div
        className={`swipe-content${drag !== undefined ? ' is-dragging' : ''}`}
        style={offset === 0 ? undefined : { transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => endGesture(event, false)}
        onPointerCancel={(event) => endGesture(event, true)}
        onClickCapture={onClickCapture}
      >
        {children}
      </div>
    </div>
  )
}
