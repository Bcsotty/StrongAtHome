import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import {
  DROP_ATTRIBUTE, LONG_PRESS_MS, UNFILED_DROP_KEY,
  autoScrollStep, dropKeyAt, movedBeyond, resolveDrop,
  type ElementAt, type Point,
} from './templateDrag'

/** Presses that start on these never begin a drag: the card's "…" menu and its open menu items. */
const NO_DRAG_SELECTOR = '.template-card-menu, .menu-list'
/** Set on <html> while a card is lifted so CSS can disable touch panning and text selection. */
export const DRAGGING_CLASS = 'is-dragging-template'
/** After a drag ends, the click the browser fires on release is swallowed for at most this long. */
const CLICK_GUARD_MS = 400

/** What the UI needs to draw an in-flight drag: the lifted card's ghost and the current drop target. */
export interface TemplateDragState {
  templateId: string
  /** Drop key of the section the card came from. */
  originKey: string
  /** Drop key a release would move the card to; undefined when releasing would cancel. */
  targetKey?: string
  /** Pointer position in viewport coordinates. */
  x: number
  y: number
  /** Where inside the card the pointer grabbed it, and the card's size, so the ghost stays under the finger. */
  offsetX: number
  offsetY: number
  width: number
  height: number
}

interface Session {
  phase: 'pending' | 'active'
  pointerId: number
  card: HTMLElement
  templateId: string
  originKey: string
  start: Point
  last: Point
  targetKey?: string
  grab: Pick<TemplateDragState, 'offsetX' | 'offsetY' | 'width' | 'height'>
  timer: number
  frame: number
  dispose: () => void
}

const elementFromDocument: ElementAt = (x, y) => document.elementFromPoint(x, y)

/**
 * Long-press-to-drag for template cards, built on Pointer Events (HTML5 drag-and-drop is unreliable on iPhone).
 *
 * Spread `containerProps` on an element that contains the cards (each marked `data-template-id`) and the drop
 * targets (marked `data-drop-folder-id`). A press that is held for `longPressMs` without moving more than a few
 * pixels lifts the card; moving earlier cancels so scrolling and tapping keep working. Releasing over a target
 * other than the card's own calls `onDrop(templateId, dropKey)`. Escape, a pointer cancel, or releasing elsewhere
 * cancels. The click that follows a lift is swallowed so a drag never opens the preview.
 */
export function useTemplateDrag({ onDrop, elementAt = elementFromDocument, longPressMs = LONG_PRESS_MS }: {
  onDrop: (templateId: string, dropKey: string) => void
  /** Hit-test used to find the drop target under the pointer. Injectable because jsdom lacks `elementFromPoint`. */
  elementAt?: ElementAt
  longPressMs?: number
}) {
  const [drag, setDrag] = useState<TemplateDragState>()
  const session = useRef<Session>(undefined)
  const removeClickGuard = useRef<() => void>(undefined)
  const latest = useRef({ onDrop, elementAt })
  useEffect(() => { latest.current = { onDrop, elementAt } })

  // iOS only honours a non-passive touchmove listener for stopping a scroll that is already under way,
  // so it is registered up front and consulted lazily; `touch-action` alone cannot change mid-gesture.
  useEffect(() => {
    const blockScroll = (event: TouchEvent) => {
      if (session.current?.phase === 'active' && event.cancelable) event.preventDefault()
    }
    window.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      window.removeEventListener('touchmove', blockScroll)
      session.current?.dispose()
      session.current = undefined
      removeClickGuard.current?.()
    }
  }, [])

  function publish(s: Session) {
    s.targetKey = resolveDrop(s.originKey, dropKeyAt(s.last, latest.current.elementAt))
    setDrag({ templateId: s.templateId, originKey: s.originKey, targetKey: s.targetKey, x: s.last.x, y: s.last.y, ...s.grab })
  }

  /** Ends the session (drop, cancel, Escape, or unmount). */
  function finish(s: Session) {
    s.dispose()
    if (session.current === s) session.current = undefined
    setDrag(undefined)
  }

  /**
   * Browsers fire a click on release after a long press. Swallow it so a drag (or a cancelled lift) never opens
   * the preview. The guard is scoped to the dragged template's card (matched by id, because a drop re-renders the card in
   * its new folder) or to the same pointer, so a click on anything else passes through untouched. It outlives the session because Escape can end it before the finger lifts; it expires
   * CLICK_GUARD_MS after the pointer is released or cancelled, is used up by the click it swallows, is dropped by
   * any other press, and is always removed on unmount.
   */
  function guardTrailingClick(templateId: string, pointerId: number) {
    removeClickGuard.current?.()
    let timer = 0
    const sameGesture = (event: Event) => (event as globalThis.PointerEvent).pointerId === pointerId
    const swallow = (event: Event) => {
      const onDraggedCard = event.target instanceof Element && event.target.closest<HTMLElement>('[data-template-id]')?.dataset.templateId === templateId
      if (!onDraggedCard && !sameGesture(event)) return
      event.preventDefault()
      event.stopPropagation()
      remove()
    }
    const release = (event: Event) => {
      if (!sameGesture(event)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(remove, CLICK_GUARD_MS)
    }
    const otherPress = (event: Event) => { if (!sameGesture(event)) remove() }
    function remove() {
      window.clearTimeout(timer)
      window.removeEventListener('click', swallow, true)
      document.removeEventListener('pointerup', release, true)
      document.removeEventListener('pointercancel', release, true)
      document.removeEventListener('pointerdown', otherPress, true)
      if (removeClickGuard.current === remove) removeClickGuard.current = undefined
    }
    window.addEventListener('click', swallow, true)
    document.addEventListener('pointerup', release, true)
    document.addEventListener('pointercancel', release, true)
    document.addEventListener('pointerdown', otherPress, true)
    removeClickGuard.current = remove
  }
  function lift(s: Session) {
    s.phase = 'active'
    guardTrailingClick(s.templateId, s.pointerId)
    document.documentElement.classList.add(DRAGGING_CLASS)
    try { s.card.setPointerCapture?.(s.pointerId) } catch { /* the pointer may already be gone */ }
    const tick = () => {
      const step = autoScrollStep(s.last.y, window.innerHeight)
      if (step !== 0) { window.scrollBy(0, step); publish(s) }
      s.frame = requestAnimationFrame(tick)
    }
    s.frame = requestAnimationFrame(tick)
    publish(s)
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (session.current || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (!(event.target instanceof Element) || event.target.closest(NO_DRAG_SELECTOR)) return
    const card = event.target.closest<HTMLElement>('[data-template-id]')
    const templateId = card?.dataset.templateId
    if (!card || !templateId) return

    const rect = card.getBoundingClientRect()
    const start = { x: event.clientX, y: event.clientY }
    const s: Session = {
      phase: 'pending', pointerId: event.pointerId, card, templateId, start, last: start, timer: 0, frame: 0,
      originKey: card.closest(`[${DROP_ATTRIBUTE}]`)?.getAttribute(DROP_ATTRIBUTE) ?? UNFILED_DROP_KEY,
      grab: { offsetX: start.x - rect.left, offsetY: start.y - rect.top, width: rect.width, height: rect.height },
      dispose: () => undefined,
    }

    const mine = (e: globalThis.PointerEvent) => e.pointerId === s.pointerId
    const onMove = (e: globalThis.PointerEvent) => {
      if (!mine(e)) return
      s.last = { x: e.clientX, y: e.clientY }
      if (s.phase === 'pending') {
        if (movedBeyond(s.start, s.last)) finish(s)
        return
      }
      if (e.cancelable) e.preventDefault()
      publish(s)
    }
    const onUp = (e: globalThis.PointerEvent) => {
      if (!mine(e)) return
      const targetKey = s.phase === 'active' ? s.targetKey : undefined
      finish(s)
      if (targetKey !== undefined) latest.current.onDrop(s.templateId, targetKey)
    }
    const onCancel = (e: globalThis.PointerEvent) => { if (mine(e)) finish(s) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(s) }

    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onCancel)
    document.addEventListener('keydown', onKey)
    s.dispose = () => {
      window.clearTimeout(s.timer)
      cancelAnimationFrame(s.frame)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onCancel)
      document.removeEventListener('keydown', onKey)
      document.documentElement.classList.remove(DRAGGING_CLASS)
      try { s.card.releasePointerCapture?.(s.pointerId) } catch { /* already released */ }
    }
    s.timer = window.setTimeout(() => lift(s), longPressMs)
    session.current = s
  }

  // Touch long-press can raise a context menu / callout; keep it from fighting the drag.
  function onContextMenu(event: MouseEvent<HTMLElement>) {
    if (session.current && event.cancelable) event.preventDefault()
  }

  return { drag, containerProps: { onPointerDown, onContextMenu } }
}
