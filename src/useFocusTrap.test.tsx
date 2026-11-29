import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useFocusTrap } from './useFocusTrap'

afterEach(cleanup)

function Trap({ onEscape, initial }: { onEscape: () => void; initial?: 'second' }) {
  const ref = useRef<HTMLDivElement>(null)
  const secondRef = useRef<HTMLButtonElement>(null)
  const { onKeyDown } = useFocusTrap({
    containerRef: ref,
    onEscape,
    getInitialFocus: initial ? () => secondRef.current : undefined,
  })
  return (
    <div ref={ref} role="dialog" aria-label="Trap" onKeyDown={onKeyDown}>
      <button type="button">First</button>
      <button type="button" ref={secondRef}>Second</button>
      <button type="button">Last</button>
    </div>
  )
}

function Host({ initial }: { initial?: 'second' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Opener</button>
      <button type="button">Outside</button>
      {open && <Trap onEscape={() => setOpen(false)} initial={initial} />}
    </>
  )
}

describe('useFocusTrap', () => {
  it('focuses the first focusable element by default and wraps Tab / Shift+Tab', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: 'Opener' }))
    const dialog = screen.getByRole('dialog')
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()

    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('honours a custom initial focus target', () => {
    render(<Host initial="second" />)
    fireEvent.click(screen.getByRole('button', { name: 'Opener' }))
    expect(screen.getByRole('button', { name: 'Second' })).toHaveFocus()
  })

  it('pulls focus back inside when it escapes the dialog', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: 'Opener' }))
    screen.getByRole('button', { name: 'Last' }).focus()
    screen.getByRole('button', { name: 'Outside' }).focus()
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('calls onEscape once and returns focus to the opener when the dialog unmounts', () => {
    const onEscape = vi.fn()
    const { rerender } = render(<Host />)
    const opener = screen.getByRole('button', { name: 'Opener' })
    opener.focus()
    fireEvent.click(opener)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()

    rerender(<Trap onEscape={onEscape} />)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onEscape).toHaveBeenCalledTimes(1)
  })
})
