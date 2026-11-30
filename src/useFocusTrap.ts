import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

const focusableSelector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

// Safari (and iOS) do not focus buttons on click, so remember the last pressed control
// to give dialogs something to return focus to. Installed once; it holds a single reference.
let lastPressed: HTMLElement | null = null
if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, a[href], [role="button"]') : null
    if (target) lastPressed = target
  }, true)
}

/** The element that should regain focus when a dialog opened right now closes. */
export function getFocusReturnTarget(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : lastPressed
}

/** How long to wait for a disabled opener to become usable again before giving up. */
const RESTORE_TIMEOUT_MS = 3000

const canTakeFocus = (element: HTMLElement) => element.isConnected && !element.matches(':disabled')

/**
 * Returns focus to `opener` after a dialog closes. Async flows often keep the trigger disabled
 * ("busy") until the confirm promise settles, which is after the dialog unmounts, and a disabled
 * button cannot take focus. In that case, wait for it to be enabled again and focus it then,
 * unless the user has meanwhile moved focus somewhere else on the page.
 */
export function restoreFocus(opener: HTMLElement | null | undefined): void {
  if (!opener?.isConnected) return
  if (canTakeFocus(opener)) { opener.focus(); return }

  const nothingFocused = () => document.activeElement === null || document.activeElement === document.body
  const stop = () => {
    observer.disconnect()
    window.clearTimeout(timer)
    document.removeEventListener('focusin', onFocusIn, true)
  }
  const check = () => {
    if (!opener.isConnected || !nothingFocused()) return stop()
    if (!canTakeFocus(opener)) return
    stop()
    opener.focus()
  }
  const onFocusIn = () => { if (!nothingFocused()) stop() }
  const observer = new MutationObserver(check)
  const timer = window.setTimeout(stop, RESTORE_TIMEOUT_MS)
  observer.observe(opener, { attributes: true, attributeFilter: ['disabled'] })
  document.addEventListener('focusin', onFocusIn, true)
}

export interface FocusTrapOptions {
  /** The dialog element that contains (and traps) focus. */
  containerRef: RefObject<HTMLElement | null>
  /** Called when Escape is pressed inside the dialog. */
  onEscape: () => void
  /** Element to focus when the dialog mounts. Defaults to the first focusable element. */
  getInitialFocus?: () => HTMLElement | null | undefined
  /** Element that opened the dialog. Defaults to whatever was focused/pressed when the dialog mounted. */
  returnFocusTo?: HTMLElement | null
}

/**
 * Modal focus management: moves focus into the dialog on mount, keeps Tab/Shift+Tab and
 * stray focus inside it, handles Escape, and returns focus to the opener on unmount.
 * Attach the returned `onKeyDown` to the dialog element.
 */
export function useFocusTrap({ containerRef, onEscape, getInitialFocus, returnFocusTo }: FocusTrapOptions): {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
} {
  // Latest-value refs let the mount-only effect below see current callbacks.
  const onEscapeRef = useRef(onEscape)
  const getInitialFocusRef = useRef(getInitialFocus)
  useEffect(() => {
    onEscapeRef.current = onEscape
    getInitialFocusRef.current = getInitialFocus
  })
  // Captured lazily during the first render, before any child autoFocus can move focus.
  const [opener] = useState(() => returnFocusTo ?? getFocusReturnTarget())

  useEffect(() => {
    const focusables = () => Array.from(containerRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
    const initial = getInitialFocusRef.current?.() ?? focusables()[0]
    initial?.focus()
    if (initial instanceof HTMLInputElement && initial.type === 'text') initial.select()
    const keepFocusInside = (event: FocusEvent) => {
      const dialog = containerRef.current
      if (!dialog || !(event.target instanceof Node) || dialog.contains(event.target)) return
      const fallback = initial?.isConnected ? initial : focusables()[0]
      fallback?.focus()
    }
    document.addEventListener('focusin', keepFocusInside)
    return () => {
      document.removeEventListener('focusin', keepFocusInside)
      restoreFocus(opener)
    }
    // Mount/unmount only: callers render a fresh dialog for every request.
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onEscapeRef.current()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = Array.from(containerRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return { onKeyDown }
}
