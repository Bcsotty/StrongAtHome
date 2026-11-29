import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SwipeToDelete } from './SwipeToDelete'

afterEach(cleanup)

const LABEL = 'Delete set 2 of Bench Press'

function setup(props: { disabled?: boolean } = {}) {
  const onDelete = vi.fn()
  render(
    <>
      <button type="button">Outside</button>
      <SwipeToDelete label={LABEL} onDelete={onDelete} {...props}>
        <div data-testid="content">Row</div>
      </SwipeToDelete>
    </>,
  )
  const content = screen.getByTestId('content').parentElement as HTMLElement
  const hiddenDelete = () => screen.getByRole('button', { name: LABEL, hidden: true })
  const swipe = (from: number, to: number, y = 100) => {
    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: from, clientY: y })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: to, clientY: y })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: to, clientY: y })
  }
  return { onDelete, content, hiddenDelete, swipe }
}

describe('SwipeToDelete', () => {
  it('keeps the Delete button out of the tab order and accessibility tree while hidden', () => {
    const { hiddenDelete } = setup()

    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
    expect(hiddenDelete()).toHaveAttribute('tabindex', '-1')
    expect(hiddenDelete().parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(hiddenDelete().parentElement).toHaveAttribute('inert')
  })

  it('reveals a focusable Delete button after a partial left swipe without deleting', () => {
    const { hiddenDelete, swipe, onDelete } = setup()

    swipe(300, 220)

    const button = screen.getByRole('button', { name: LABEL })
    expect(button).toHaveAttribute('tabindex', '0')
    expect(hiddenDelete().parentElement).not.toHaveAttribute('inert')
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('calls onDelete when tapping the revealed Delete button and closes again', () => {
    const { swipe, onDelete } = setup()
    swipe(300, 220)

    fireEvent.click(screen.getByRole('button', { name: LABEL }))

    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
  })

  it('calls onDelete after a swipe past the threshold', () => {
    const { swipe, onDelete } = setup()

    swipe(320, 40)

    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('closes when swiped back to the right', () => {
    const { swipe, onDelete } = setup()
    swipe(300, 220)

    swipe(200, 320)

    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('closes when tapping outside', () => {
    const { swipe } = setup()
    swipe(300, 220)

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))

    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
  })

  it('closes on Escape', () => {
    const { swipe } = setup()
    swipe(300, 220)

    fireEvent.keyDown(screen.getByRole('button', { name: LABEL }), { key: 'Escape' })

    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
  })

  it('ignores mostly vertical gestures so scrolling is not hijacked', () => {
    const { content, onDelete, hiddenDelete } = setup()

    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: 300, clientY: 100 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 270, clientY: 180 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 190 })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 190 })

    expect(onDelete).not.toHaveBeenCalled()
    expect(hiddenDelete().parentElement).toHaveAttribute('aria-hidden', 'true')
  })

  it('does not swallow ordinary taps on the content while closed', () => {
    const onClick = vi.fn()
    render(<SwipeToDelete label="Delete x" onDelete={vi.fn()}><button type="button" onClick={onClick}>Inner</button></SwipeToDelete>)

    fireEvent.click(screen.getByRole('button', { name: 'Inner' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('renders only the children when disabled', () => {
    setup({ disabled: true })

    expect(screen.getByTestId('content')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: LABEL, hidden: true })).toBeNull()
  })
})
