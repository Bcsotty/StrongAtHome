import { cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScrollLock } from './useScrollLock'

function Locker({ enabled }: { enabled?: boolean }) {
  useScrollLock(enabled)
  return null
}

const scrollTo = vi.fn()

beforeEach(() => {
  scrollTo.mockReset()
  vi.spyOn(window, 'scrollTo').mockImplementation(scrollTo)
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.body.removeAttribute('style')
})

describe('useScrollLock', () => {
  it('pins the body in place at the current scroll offset', () => {
    render(<Locker />)

    const { style } = document.body
    expect(style.position).toBe('fixed')
    expect(style.top).toBe('-240px')
    expect(style.left).toBe('0px')
    expect(style.right).toBe('0px')
    expect(style.width).toBe('100%')
  })

  it('restores the previous inline styles and scroll position on unlock', () => {
    document.body.style.top = '5px'
    document.body.style.width = '50%'
    const { unmount } = render(<Locker />)

    unmount()

    const { style } = document.body
    expect(style.position).toBe('')
    expect(style.top).toBe('5px')
    expect(style.width).toBe('50%')
    expect(style.left).toBe('')
    expect(style.right).toBe('')
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 240)
  })

  it('stays locked until the last of several nested locks is released', () => {
    const outer = render(<Locker />)
    const inner = render(<Locker />)
    // The second lock must not re-read scrollY from the already pinned page.
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    expect(document.body.style.top).toBe('-240px')

    inner.unmount()
    expect(document.body.style.position).toBe('fixed')
    expect(scrollTo).not.toHaveBeenCalled()

    outer.unmount()
    expect(document.body.style.position).toBe('')
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 240)
  })

  it('does nothing while disabled and locks when it becomes enabled', () => {
    const { rerender, unmount } = render(<Locker enabled={false} />)
    expect(document.body.style.position).toBe('')

    rerender(<Locker enabled />)
    expect(document.body.style.position).toBe('fixed')

    unmount()
    expect(document.body.style.position).toBe('')
  })

  it('is balanced under React StrictMode double mounting', () => {
    const { unmount } = render(<StrictMode><Locker /></StrictMode>)
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.top).toBe('-240px')

    unmount()
    expect(document.body.style.position).toBe('')
    expect(document.body.style.top).toBe('')
  })
})
