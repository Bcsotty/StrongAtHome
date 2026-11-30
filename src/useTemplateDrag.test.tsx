import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ElementAt } from './templateDrag'
import { DRAGGING_CLASS, useTemplateDrag } from './useTemplateDrag'

const HOLD = 350

let hovered: Element | null = null
const elementAt: ElementAt = () => hovered

function Harness({ onDrop, onOpen, onElsewhere }: { onDrop: (templateId: string, dropKey: string) => void; onOpen: () => void; onElsewhere: () => void }) {
  const { drag, containerProps } = useTemplateDrag({ onDrop, elementAt })
  return (
    <div {...containerProps}>
      <section data-drop-folder-id="" aria-label="Unfiled">
        <div data-template-id="t1">
          <button type="button" onClick={onOpen}>Push day</button>
          <div className="template-card-menu"><button type="button">Actions</button></div>
        </div>
      </section>
      <section data-drop-folder-id="f1" aria-label="Folder one"><p>Folder one body</p></section>
      <button type="button" onClick={onElsewhere}>Elsewhere</button>
      <p data-testid="state">{drag ? `${drag.templateId}|${drag.originKey}|${drag.targetKey ?? 'none'}` : 'idle'}</p>
    </div>
  )
}

const state = () => screen.getByTestId('state').textContent
const press = (x = 50, y = 300) => fireEvent.pointerDown(screen.getByRole('button', { name: 'Push day' }), { clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'touch' })
const move = (x: number, y: number) => fireEvent.pointerMove(document, { clientX: x, clientY: y, pointerId: 1 })
const release = () => fireEvent.pointerUp(document, { pointerId: 1 })
const hold = () => act(() => { vi.advanceTimersByTime(HOLD) })
const over = (name: string) => { hovered = screen.getByLabelText(name) }

function setup() {
  const onDrop = vi.fn()
  const onOpen = vi.fn()
  const onElsewhere = vi.fn()
  render(<Harness onDrop={onDrop} onOpen={onOpen} onElsewhere={onElsewhere} />)
  return { onDrop, onOpen, onElsewhere }
}

beforeEach(() => { vi.useFakeTimers(); hovered = null })
afterEach(() => {
  vi.restoreAllMocks()
  // Let any trailing-click guard finish (pointer release, then its timeout) so it cannot leak into the next test.
  release()
  act(() => { vi.runOnlyPendingTimers() })
  cleanup()
  vi.useRealTimers()
})

describe('useTemplateDrag', () => {
  it('lifts the card after the long press and reports its origin', () => {
    setup()
    press()
    expect(state()).toBe('idle')
    hold()
    expect(state()).toBe('t1||none')
    expect(document.documentElement).toHaveClass(DRAGGING_CLASS)
  })

  it('cancels when the pointer moves more than 8px before the long press, so scrolling still works', () => {
    const { onDrop } = setup()
    press()
    move(50, 320)
    hold()
    expect(state()).toBe('idle')
    over('Folder one')
    release()
    expect(onDrop).not.toHaveBeenCalled()
    expect(document.documentElement).not.toHaveClass(DRAGGING_CLASS)
  })

  it('tolerates small jitter before the long press', () => {
    setup()
    press()
    move(53, 303)
    hold()
    expect(state()).toBe('t1||none')
  })

  it('does not lift when released before the long press, leaving the tap to the click handler', () => {
    const { onDrop, onOpen } = setup()
    press()
    act(() => { vi.advanceTimersByTime(HOLD - 50) })
    release()
    hold()
    expect(state()).toBe('idle')
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('highlights the hovered target and drops onto it on release', () => {
    const { onDrop } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    expect(state()).toBe('t1||f1')
    release()
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('t1', 'f1')
    expect(state()).toBe('idle')
    expect(document.documentElement).not.toHaveClass(DRAGGING_CLASS)
  })

  it('does not treat the card\'s own section as a target, and cancels the drop there', () => {
    const { onDrop } = setup()
    press()
    hold()
    over('Unfiled')
    move(60, 310)
    expect(state()).toBe('t1||none')
    release()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('cancels when released outside every target', () => {
    const { onDrop } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    hovered = document.body
    move(70, 320)
    expect(state()).toBe('t1||none')
    release()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('cancels on Escape and does not drop on the later release', () => {
    const { onDrop } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(state()).toBe('idle')
    release()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('cancels on pointercancel', () => {
    const { onDrop } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    fireEvent.pointerCancel(document, { pointerId: 1 })
    expect(state()).toBe('idle')
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('swallows the click that follows a completed drag so the preview does not open', () => {
    const { onOpen } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    release()
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }))
    expect(onOpen).not.toHaveBeenCalled()
    // Only the one click is swallowed: a later tap opens as normal.
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('stops swallowing clicks shortly after a drag, so a later tap is never lost', () => {
    const { onOpen } = setup()
    press()
    hold()
    release()
    act(() => { vi.advanceTimersByTime(500) })
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('never swallows a click on something other than the dragged card, even right after the drag', () => {
    const { onOpen, onElsewhere } = setup()
    press()
    hold()
    over('Folder one')
    move(60, 310)
    release()
    fireEvent.click(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(onElsewhere).toHaveBeenCalledTimes(1)
    // The elsewhere click did not use up the guard: the dragged card's own trailing click is still swallowed.
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }))
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('does not swallow anything while the finger is still down after Escape cancelled the drag', () => {
    const { onElsewhere } = setup()
    press()
    hold()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(onElsewhere).toHaveBeenCalledTimes(1)
  })

  it('expires 400 ms after release even if no click ever arrives', () => {
    const { onOpen } = setup()
    press()
    hold()
    release()
    act(() => { vi.advanceTimersByTime(399) })
    expect(fireEvent.click(screen.getByRole('button', { name: 'Push day' }))).toBe(false)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('removes its click guard when unmounted right after a drag', () => {
    setup()
    press()
    hold()
    release()
    cleanup()
    const stray = document.createElement('button')
    document.body.append(stray)
    expect(fireEvent.click(stray)).toBe(true)
    stray.remove()
  })

  it('ignores presses that start on the card menu', () => {
    setup()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions' }), { clientX: 5, clientY: 5, pointerId: 1, button: 0, pointerType: 'touch' })
    hold()
    expect(state()).toBe('idle')
  })

  it('ignores secondary mouse buttons', () => {
    setup()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Push day' }), { clientX: 5, clientY: 5, pointerId: 1, button: 2, pointerType: 'mouse' })
    hold()
    expect(state()).toBe('idle')
  })

  it('prevents the context menu only while a press or drag is in progress', () => {
    setup()
    const target = screen.getByRole('button', { name: 'Push day' })
    expect(fireEvent.contextMenu(target)).toBe(true)
    press()
    hold()
    expect(fireEvent.contextMenu(target)).toBe(false)
  })

  it('cancels touchmove scrolling only while a card is lifted', () => {
    setup()
    const target = screen.getByRole('button', { name: 'Push day' })
    expect(fireEvent.touchMove(target)).toBe(true)
    press()
    expect(fireEvent.touchMove(target)).toBe(true)
    hold()
    expect(fireEvent.touchMove(target)).toBe(false)
  })

  it('removes its listeners and the page class when unmounted mid-drag', () => {
    const { onDrop } = setup()
    press()
    hold()
    cleanup()
    expect(document.documentElement).not.toHaveClass(DRAGGING_CLASS)
    release()
    expect(onDrop).not.toHaveBeenCalled()
  })
})

describe('auto-scroll while lifted', () => {
  // The page scrolls when the pointer is within the edge zone, so whatever is under a *stationary* pointer changes.
  // The drop target must follow the content under the pointer, and a release must use that latest target, not the one
  // the pointer first reached. (UAT-17: a header dragged into the top edge zone scrolled away before the release.)
  const frame = () => act(() => { vi.advanceTimersByTime(16) })

  it('does not scroll while the pointer is away from the viewport edges', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    setup()
    press(50, 300)
    hold()
    move(60, window.innerHeight / 2)
    frame()
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('scrolls up near the top edge and re-targets from the content now under a stationary pointer', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => { hovered = screen.getByLabelText('Unfiled') })
    const { onDrop } = setup()
    press(50, 300)
    hold()
    over('Folder one')
    move(60, 20)
    expect(state()).toBe('t1||f1')

    frame()
    expect(scrollBy).toHaveBeenCalledWith(0, expect.any(Number))
    expect(scrollBy.mock.calls[0][1]).toBeLessThan(0)
    // The content under the pointer is now the card's own section: no target, so releasing cancels.
    expect(state()).toBe('t1||none')
    release()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('scrolls down near the bottom edge and drops on the target that scrolled under the pointer', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => { over('Folder one') })
    const { onDrop } = setup()
    press(50, 300)
    hold()
    move(60, window.innerHeight - 10)
    expect(state()).toBe('t1||none')

    frame()
    expect(scrollBy.mock.calls[0][1]).toBeGreaterThan(0)
    expect(state()).toBe('t1||f1')
    release()
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('t1', 'f1')
  })

  it('stops scrolling once the drag ends', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    setup()
    press(50, 300)
    hold()
    move(60, 10)
    frame()
    const calls = scrollBy.mock.calls.length
    release()
    frame()
    frame()
    expect(scrollBy.mock.calls.length).toBe(calls)
  })
})