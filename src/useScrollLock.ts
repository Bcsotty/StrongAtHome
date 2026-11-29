import { useEffect } from 'react'

const lockedProperties = ['position', 'top', 'left', 'right', 'width'] as const

// Shared by every modal: nested modals (a prompt over a sheet) and StrictMode's
// mount/unmount/mount all balance through this count, so only the first lock pins the page
// and only the last unlock releases it.
let lockCount = 0
let savedScrollY = 0
let savedStyles: Record<(typeof lockedProperties)[number], string> | null = null

function lock() {
  if (lockCount++ > 0) return
  const { style } = document.body
  savedScrollY = window.scrollY
  savedStyles = Object.fromEntries(lockedProperties.map((property) => [property, style[property]])) as NonNullable<typeof savedStyles>
  // iOS Safari ignores `overflow: hidden` on the body for touch scrolling, so pin the body instead.
  style.position = 'fixed'
  style.top = `-${savedScrollY}px`
  style.left = '0'
  style.right = '0'
  style.width = '100%'
}

function unlock() {
  if (--lockCount > 0) return
  lockCount = 0
  const { style } = document.body
  for (const property of lockedProperties) style[property] = savedStyles?.[property] ?? ''
  savedStyles = null
  window.scrollTo(0, savedScrollY)
}

/** Freezes the page behind a modal (including iOS touch scrolling) while `enabled`. Ref-counted. */
export function useScrollLock(enabled = true): void {
  useEffect(() => {
    if (!enabled) return
    lock()
    return unlock
  }, [enabled])
}
