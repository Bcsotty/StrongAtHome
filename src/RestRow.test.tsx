import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RestRow } from './RestRow'

afterEach(cleanup)

function setup(props: Partial<React.ComponentProps<typeof RestRow>> = {}) {
  const onChange = vi.fn()
  const onDelete = vi.fn()
  render(<RestRow exerciseName="Bench Press" setNumber={2} seconds={90} onChange={onChange} onDelete={onDelete} {...props} />)
  return { onChange, onDelete }
}

const startEdit = () => fireEvent.click(screen.getByRole('button', { name: 'Rest after set 2 of Bench Press: 1:30' }))
const field = () => screen.getByRole('textbox', { name: 'Rest after set 2 of Bench Press' })

describe('RestRow', () => {
  it('is a button naming the set and the formatted rest', () => {
    setup()

    const button = screen.getByRole('button', { name: 'Rest after set 2 of Bench Press: 1:30' })
    expect(button).toHaveTextContent('1:30')
  })

  it('swaps in a numeric input prefilled with the clock when tapped', () => {
    setup()
    startEdit()

    expect(field()).toHaveValue('1:30')
    expect(field()).toHaveAttribute('inputmode', 'numeric')
    expect(field()).toHaveFocus()
  })

  it('commits an m:ss value on Enter', () => {
    const { onChange } = setup()
    startEdit()

    fireEvent.change(field(), { target: { value: '2:15' } })
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(onChange).toHaveBeenCalledExactlyOnceWith(135)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('button', { name: /^Rest after set 2/ })).toHaveFocus()
  })

  it('commits plain seconds on blur', () => {
    const { onChange } = setup()
    startEdit()

    fireEvent.change(field(), { target: { value: '45' } })
    fireEvent.blur(field())

    expect(onChange).toHaveBeenCalledExactlyOnceWith(45)
  })

  it('cancels on Escape without calling onChange', () => {
    const { onChange } = setup()
    startEdit()

    fireEvent.change(field(), { target: { value: '5:00' } })
    fireEvent.keyDown(field(), { key: 'Escape' })
    fireEvent.blur(screen.queryByRole('textbox') ?? document.body)

    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Rest after set 2 of Bench Press: 1:30' })).toBeInTheDocument()
  })

  it.each(['abc', '', '1:75', '3601', '1:00:01'])('reverts invalid input %j without calling onChange', (value) => {
    const { onChange } = setup()
    startEdit()

    fireEvent.change(field(), { target: { value } })
    fireEvent.blur(field())

    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Rest after set 2 of Bench Press: 1:30' })).toBeInTheDocument()
  })

  it('accepts the 3600 second maximum', () => {
    const { onChange } = setup()
    startEdit()

    fireEvent.change(field(), { target: { value: '1:00:00' } })
    fireEvent.blur(field())

    expect(onChange).toHaveBeenCalledExactlyOnceWith(3600)
  })

  it('does not call onChange when the value is unchanged', () => {
    const { onChange } = setup()
    startEdit()

    fireEvent.blur(field())

    expect(onChange).not.toHaveBeenCalled()
  })

  it('shows the countdown and progress while remainingSeconds is set', () => {
    const { container } = render(<RestRow exerciseName="Bench Press" setNumber={1} seconds={100} remainingSeconds={25} onChange={vi.fn()} onDelete={vi.fn()} />)

    const button = screen.getByRole('button', { name: 'Rest after set 1 of Bench Press: 1:40, 0:25 remaining' })
    expect(button).toHaveTextContent('0:25')
    expect(container.querySelector<HTMLElement>('.rest-progress')?.style.width).toBe('75%')
  })

  it('is removed by a swipe, through the Remove rest action', () => {
    const { onDelete } = setup()
    const content = document.querySelector('.swipe-content') as HTMLElement

    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: 320, clientY: 50 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 50 })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 50 })

    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('reveals a named Remove action after a partial swipe', () => {
    const { onDelete } = setup()
    const content = document.querySelector('.swipe-content') as HTMLElement
    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: 300, clientY: 50 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 220, clientY: 50 })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: 220, clientY: 50 })

    fireEvent.click(screen.getByRole('button', { name: 'Remove rest after set 2 of Bench Press' }))

    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('is a plain, non-interactive row when disabled', () => {
    setup({ disabled: true })

    expect(screen.getByRole('button', { name: /^Rest after set 2/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^Remove rest/, hidden: true })).toBeNull()
  })
})
