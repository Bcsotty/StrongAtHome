import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Workout } from './domain/types'
import { CancelWorkoutButton, WorkoutHeader, type WorkoutHeaderProps } from './WorkoutHeader'
import { formatHistoryDate } from './WorkoutHistory'

afterEach(cleanup)

const startedAt = '2026-10-26T09:30:00.000Z'
const workout: Workout = { id: 'w1', name: 'Push day', startedAt, createdAt: startedAt, updatedAt: startedAt }

function setup(overrides: Partial<WorkoutHeaderProps> = {}) {
  const props: WorkoutHeaderProps = {
    workout, finished: false, elapsedSeconds: 125,
    onFinish: vi.fn(), onEditDetails: vi.fn(), onSaveAsTemplate: vi.fn(), onCancelWorkout: vi.fn(),
    ...overrides,
  }
  render(<WorkoutHeader {...props} />)
  return props
}

describe('WorkoutHeader (in progress)', () => {
  it('shows the workout name as the heading, the app date format and the elapsed time', () => {
    setup()

    const heading = screen.getByRole('heading', { level: 1, name: 'Push day' })
    expect(heading).toHaveAttribute('id', 'workout-title')
    expect(screen.getByText(formatHistoryDate(startedAt))).toBeInTheDocument()
    expect(screen.getByText('Elapsed time').parentElement).toHaveTextContent('Elapsed time 2:05')
  })

  it('falls back to the automatic name when the workout has none', () => {
    setup({ workout: { ...workout, name: undefined } })

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/workout$/i)
  })

  it('keeps the stopwatch out of live regions and the toolbar copy out of the accessibility tree', () => {
    setup()

    expect(document.querySelector('[role="status"], [role="timer"], [aria-live]')).toBeNull()
    expect(document.querySelector('.workout-toolbar-time')).toHaveAttribute('aria-hidden', 'true')
    expect(document.querySelector('.workout-toolbar-time')).toHaveTextContent('2:05')
  })

  it('renders hours only once the workout passes an hour', () => {
    const { unmount } = render(<WorkoutHeader {...{ workout, finished: false, elapsedSeconds: 3599, onFinish: vi.fn(), onEditDetails: vi.fn(), onSaveAsTemplate: vi.fn(), onCancelWorkout: vi.fn() }} />)
    expect(screen.getByText('Elapsed time').parentElement).toHaveTextContent('Elapsed time 59:59')
    unmount()

    setup({ elapsedSeconds: 3600 + 62 })
    expect(screen.getByText('Elapsed time').parentElement).toHaveTextContent('Elapsed time 1:01:02')
  })

  it('calls onFinish from the Finish button and respects finishDisabled', () => {
    const props = setup()

    const button = screen.getByRole('button', { name: 'Finish workout' })
    expect(button).toHaveTextContent('Finish')
    fireEvent.click(button)
    expect(props.onFinish).toHaveBeenCalledOnce()

    cleanup()
    setup({ finishDisabled: true })
    expect(screen.getByRole('button', { name: 'Finish workout' })).toBeDisabled()
  })

  it('offers edit, template and destructive cancel actions in the options menu', () => {
    const props = setup()

    fireEvent.click(screen.getByRole('button', { name: 'Workout options' }))
    const items = within(screen.getByRole('menu', { name: 'Workout options' })).getAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Edit name & notes', 'Save as template', 'Cancel workout'])
    expect(items[2]).toHaveClass('is-destructive')

    fireEvent.click(items[0])
    expect(props.onEditDetails).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Workout options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    expect(props.onSaveAsTemplate).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Workout options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel workout' }))
    expect(props.onCancelWorkout).toHaveBeenCalledOnce()
  })
})

describe('WorkoutHeader (finished)', () => {
  it('hides Finish, shows Completed with the final duration and only offers Save as template', () => {
    const props = setup({ finished: true, elapsedSeconds: 2723 })

    expect(screen.queryByRole('button', { name: 'Finish workout' })).not.toBeInTheDocument()
    expect(screen.getByText('Completed').parentElement).toHaveTextContent('Completed · 45:23')
    expect(screen.queryByText(/Elapsed time/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Workout options' }))
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Save as template'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }))
    expect(props.onSaveAsTemplate).toHaveBeenCalledOnce()
  })
})

describe('CancelWorkoutButton', () => {
  it('is a button named "Cancel workout" that calls onCancel', () => {
    const onCancel = vi.fn()
    render(<CancelWorkoutButton onCancel={onCancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel workout' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })
})
