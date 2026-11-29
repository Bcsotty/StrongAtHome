/**
 * Pure helpers for dragging a template card onto a folder (geometry, hit-testing, wording).
 * They have no React or DOM-global dependencies so they can be unit-tested; the pointer state machine
 * lives in `useTemplateDrag`.
 *
 * Drop targets are marked up with `data-drop-folder-id="<folder id>"`; the unfiled "My templates" group
 * uses the empty string. A "drop key" is that attribute value; `undefined` means "not over any target".
 */

/** How long a press must be held, without moving, before the card lifts. */
export const LONG_PRESS_MS = 350
/** Moving further than this before the card lifts cancels the press, so scrolling and taps keep working. */
export const CANCEL_DISTANCE_PX = 8
/** Distance from the top/bottom of the viewport inside which the page auto-scrolls during a drag. */
export const AUTOSCROLL_EDGE_PX = 80
/** Fastest auto-scroll speed, in pixels per animation frame (reached right at the viewport edge). */
export const AUTOSCROLL_MAX_STEP_PX = 18

export const DROP_ATTRIBUTE = 'data-drop-folder-id'
export const UNFILED_DROP_KEY = ''

export interface Point { x: number; y: number }
/** `document.elementFromPoint`, injectable because jsdom does not implement it. */
export type ElementAt = (x: number, y: number) => Element | null
/** How a folder section should present itself while a drag is in progress. */
export type DropState = 'idle' | 'available' | 'target' | 'origin'

export const dropKeyFor = (folderId: string | undefined) => folderId ?? UNFILED_DROP_KEY
export const folderIdForDropKey = (key: string) => key === UNFILED_DROP_KEY ? undefined : key

export function movedBeyond(from: Point, to: Point, threshold = CANCEL_DISTANCE_PX) {
  return Math.hypot(to.x - from.x, to.y - from.y) > threshold
}

/** The drop key of the drop target under `point`, or undefined when the point is not over one. */
export function dropKeyAt(point: Point, elementAt: ElementAt): string | undefined {
  const target = elementAt(point.x, point.y)?.closest(`[${DROP_ATTRIBUTE}]`)
  return target?.getAttribute(DROP_ATTRIBUTE) ?? undefined
}

/** The key a drop would move the template to, or undefined when it should cancel (outside a target, or its own folder). */
export function resolveDrop(originKey: string, hoverKey: string | undefined) {
  return hoverKey === undefined || hoverKey === originKey ? undefined : hoverKey
}

export function dropStateFor(drag: { originKey: string; targetKey?: string } | undefined, key: string): DropState {
  if (!drag) return 'idle'
  if (key === drag.targetKey) return 'target'
  return key === drag.originKey ? 'origin' : 'available'
}

/**
 * Pixels to scroll the page this frame: negative near the top edge, positive near the bottom edge,
 * faster the closer the pointer is to (or beyond) the edge, and 0 elsewhere.
 */
export function autoScrollStep(y: number, viewportHeight: number, edge = AUTOSCROLL_EDGE_PX, maxStep = AUTOSCROLL_MAX_STEP_PX) {
  const speed = (depth: number) => Math.ceil(maxStep * Math.min(1, depth / edge))
  if (y < edge) return -speed(edge - y)
  if (y > viewportHeight - edge) return speed(y - (viewportHeight - edge))
  return 0
}

export const moveAnnouncement = (templateName: string, destinationName: string) => `Moved ${templateName} to ${destinationName}`
