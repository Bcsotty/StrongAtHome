import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExerciseSetCard, type ExerciseSetCardProps } from './ExerciseSetCard'

afterEach(cleanup)

const rows: ExerciseSetCardProps['rows'] = [
  { id: 'a', number: 1, previous: '15 lb × 9', reps: '9', durationSeconds: '', load: '15', completed: true, hasRest: true, restSeconds: 90 },
  { id: 'b', number: 2, reps: '', durationSeconds: '', load: '', completed: false, hasRest: false, restSeconds: 90 },
]

function setup(overrides: Partial<ExerciseSetCardProps> = {}) {
  const handlers = {
    onMove: vi.fn(), onRemove: vi.fn(), onAddSet: vi.fn(), onToggleStopwatch: vi.fn(), onChange: vi.fn(), onCommit: vi.fn(),
    onToggleComplete: vi.fn(), onDelete: vi.fn(), onToggleRest: vi.fn(), onToggleLoadSign: vi.fn(), onRestChange: vi.fn(), onRestDelete: vi.fn(),
  }
  render(<ExerciseSetCard exerciseName="Bench Press" mode="reps-load" unit="lb" index={1} count={3} rows={rows} defaultRestSeconds={120} {...handlers} {...overrides} />)
  return handlers
}

describe('ExerciseSetCard', () => {
  it('renders the name as a heading, the column header and the add-set footer with the default rest', () => {
    setup()

    expect(screen.getByRole('heading', { level: 2, name: 'Bench Press' })).toBeInTheDocument()
    const add = screen.getByRole('button', { name: 'Add set to Bench Press' })
    expect(add).toHaveTextContent('+ Add Set (2:00)')
    expect(screen.getByText('Previous').parentElement).toHaveAttribute('aria-hidden', 'true')
  })

  it('moves the exercise and disables the arrows at the ends', () => {
    const { onMove } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Move Bench Press up' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Bench Press down' }))
    expect(onMove.mock.calls).toEqual([[-1], [1]])

    cleanup()
    setup({ index: 0, count: 1 })
    expect(screen.getByRole('button', { name: 'Move Bench Press up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Bench Press down' })).toBeDisabled()
  })

  it('removes the exercise from its actions menu', () => {
    const { onRemove } = setup()

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Bench Press' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove exercise' }))

    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('adds a set', () => {
    const { onAddSet } = setup()

    fireEvent.click(screen.getByRole('button', { name: 'Add set to Bench Press' }))

    expect(onAddSet).toHaveBeenCalledTimes(1)
  })

  it('disables adding at 50 sets and explains why, and re-enables below the limit', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({ id: `r${index}`, number: index + 1, reps: '5', durationSeconds: '', load: '', completed: false, hasRest: false, restSeconds: 90 }))
    const { onAddSet } = setup({ rows: fifty })
    const add = screen.getByRole('button', { name: 'Add set to Bench Press' })
    expect(add).toBeDisabled()
    const hint = screen.getByText('Limit of 50 sets.')
    expect(add).toHaveAttribute('aria-describedby', hint.id)
    expect(hint.id).not.toBe('')
    fireEvent.click(add)
    expect(onAddSet).not.toHaveBeenCalled()

    cleanup()
    setup({ rows: fifty.slice(0, 49) })
    expect(screen.getByRole('button', { name: 'Add set to Bench Press' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add set to Bench Press' })).not.toHaveAttribute('aria-describedby')
    expect(screen.queryByText('Limit of 50 sets.')).toBeNull()
  })

  it('does not offer to add sets, or show the limit, on a finished workout', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({ id: `r${index}`, number: index + 1, reps: '5', durationSeconds: '', load: '', completed: true, hasRest: false, restSeconds: 90 }))
    setup({ rows: fifty, finished: true })
    expect(screen.queryByText('Limit of 50 sets.')).toBeNull()
  })
  it('shows a rest row only after sets that have one, and wires its edits by row id', () => {
    const { onRestChange } = setup()

    expect(screen.getAllByRole('button', { name: /^Rest after set/ })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Rest after set 1 of Bench Press: 1:30' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Rest after set 1 of Bench Press' }), { target: { value: '2:00' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Rest after set 1 of Bench Press' }), { key: 'Enter' })

    expect(onRestChange).toHaveBeenCalledExactlyOnceWith('a', 120)
  })

  it('wires per-row callbacks with the row id', () => {
    const h = setup()

    fireEvent.change(screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' }), { target: { value: '8' } })
    fireEvent.blur(screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete set 2 of Bench Press' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set 2 options for Bench Press' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add rest timer' }))

    expect(h.onChange).toHaveBeenCalledWith('b', { reps: '8' })
    expect(h.onCommit).toHaveBeenCalledWith('b')
    expect(h.onToggleComplete).toHaveBeenCalledWith('b')
    expect(h.onToggleRest).toHaveBeenCalledWith('b')
    expect(screen.getByRole('button', { name: 'Complete set 1 of Bench Press' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('deletes a set by swiping its row', () => {
    const { onDelete } = setup()
    const content = screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' }).closest('.swipe-content') as HTMLElement

    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: 320, clientY: 80 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 80 })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 80 })

    expect(onDelete).toHaveBeenCalledExactlyOnceWith('b')
    expect(screen.getByRole('button', { name: 'Delete set 2 of Bench Press', hidden: true })).toBeInTheDocument()
  })

  it('removes a rest by swiping its row', () => {
    const { onRestDelete } = setup()
    const content = screen.getByRole('button', { name: /^Rest after set 1/ }).closest('.swipe-content') as HTMLElement

    fireEvent.pointerDown(content, { pointerId: 1, isPrimary: true, clientX: 320, clientY: 80 })
    fireEvent.pointerMove(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 80 })
    fireEvent.pointerUp(content, { pointerId: 1, isPrimary: true, clientX: 40, clientY: 80 })

    expect(onRestDelete).toHaveBeenCalledExactlyOnceWith('a')
  })

  it('leaves hidden Delete buttons out of the tab order', () => {
    setup()

    for (const button of screen.getAllByRole('button', { name: /^(Delete set|Remove rest after set)/, hidden: true })) {
      expect(button).toHaveAttribute('tabindex', '-1')
      expect(button.parentElement).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('hides the load column for rep-only modes and shows Time for timed modes', () => {
    setup({ mode: 'reps' })
    expect(screen.queryByRole('textbox', { name: /^Load/ })).toBeNull()
    expect(screen.queryByText('lb')).toBeNull()
    cleanup()

    setup({ mode: 'time-load' })
    expect(screen.getByText('Time')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Time for set 1 of Bench Press' })).toBeInTheDocument()
  })

  it('offers a stopwatch for timed modes that toggles and shows elapsed time while running', () => {
    const { onToggleStopwatch } = setup({ mode: 'time', stopwatch: { running: false, elapsedSeconds: 0 } })
    fireEvent.click(screen.getByRole('button', { name: 'Start stopwatch for Bench Press' }))
    expect(onToggleStopwatch).toHaveBeenCalledTimes(1)
    cleanup()

    setup({ mode: 'time', stopwatch: { running: true, elapsedSeconds: 65 } })
    expect(screen.getByRole('button', { name: 'Stop stopwatch for Bench Press' })).toHaveTextContent('1:05')
  })

  it('has no stopwatch for rep modes', () => {
    setup({ mode: 'reps-load', stopwatch: { running: false, elapsedSeconds: 0 } })

    expect(screen.queryByRole('button', { name: /stopwatch/ })).toBeNull()
  })

  it('renders read-only when finished', () => {
    setup({ finished: true })

    expect(screen.getByRole('heading', { name: 'Bench Press' })).toBeInTheDocument()
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(document.querySelector('.swipe-row')).toBeNull()
    const first = screen.getByRole('group', { name: 'Set 1 of Bench Press' })
    expect(within(first).getByText('15')).toBeInTheDocument()
    expect(within(first).getByText('Completed')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Set 2 of Bench Press' })).getByText('Not completed')).toBeInTheDocument()
  })
})
