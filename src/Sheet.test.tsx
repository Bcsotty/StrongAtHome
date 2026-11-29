import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from './Sheet'

afterEach(cleanup)

function Harness({ onClose = () => undefined }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open sheet</button>
      {open && (
        <Sheet title="Push day" action={<button type="button">Edit</button>} onClose={() => { onClose(); setOpen(false) }}>
          <p>Body copy</p>
        </Sheet>
      )}
    </>
  )
}

describe('Sheet', () => {
  it('is a modal dialog named by its title, with a Close button and its header action', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))

    const dialog = screen.getByRole('dialog', { name: 'Push day' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible()
    expect(screen.getByText('Body copy')).toBeVisible()
  })

  it('moves focus into the dialog and returns it to the opener when closed', () => {
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Open sheet' })
    fireEvent.click(opener)
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('closes on Escape', () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes when the backdrop is pressed but not when the sheet itself is', () => {
    const onClose = vi.fn()
    const { container } = render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))

    fireEvent.mouseDown(screen.getByText('Body copy'))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.mouseDown(container.ownerDocument.querySelector('.sheet-backdrop') as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps Tab inside the dialog', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))
    const close = screen.getByRole('button', { name: 'Close' })
    const edit = screen.getByRole('button', { name: 'Edit' })

    edit.focus()
    fireEvent.keyDown(edit, { key: 'Tab' })
    expect(close).toHaveFocus()

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })
    expect(edit).toHaveFocus()
  })

  it('locks background scrolling while open and releases it on close', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))
    expect(document.body.style.position).toBe('fixed')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(document.body.style.position).toBe('')
  })
})
