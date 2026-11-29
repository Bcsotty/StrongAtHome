import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MeasurementMode } from './domain/types'
import { SetRow, type SetRowProps, type SetRowView } from './SetRow'

afterEach(cleanup)

const view: SetRowView = { id: 's1', number: 2, previous: '15 lb × 9', reps: '10', durationSeconds: '45', load: '20', completed: false, hasRest: true }

function setup(overrides: Partial<SetRowProps> = {}, viewPatch: Partial<SetRowView> = {}, mode: MeasurementMode = 'reps-load') {
  const handlers = { onChange: vi.fn(), onCommit: vi.fn(), onToggleComplete: vi.fn(), onDelete: vi.fn(), onToggleRest: vi.fn(), onToggleLoadSign: vi.fn() }
  render(<SetRow exerciseName="Bench Press" mode={mode} unit="lb" view={{ ...view, ...viewPatch }} {...handlers} {...overrides} />)
  return handlers
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Set 2 options for Bench Press' }))

describe('SetRow', () => {
  it('exposes load, reps and complete controls by accessible name, with previous text', () => {
    setup()

    expect(screen.getByRole('textbox', { name: 'Load (lb) for set 2 of Bench Press' })).toHaveValue('20')
    expect(screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' })).toHaveValue('10')
    expect(screen.getByRole('textbox', { name: 'Load (lb) for set 2 of Bench Press' })).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' })).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByRole('button', { name: 'Complete set 2 of Bench Press' })).toBeInTheDocument()
    expect(screen.getByText('15 lb × 9')).toBeInTheDocument()
  })

  it('shows a dash when there is no previous result', () => {
    setup({}, { previous: undefined })

    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('shows only a time input for time modes and only reps for rep-only modes', () => {
    setup({}, {}, 'time')
    expect(screen.getByRole('textbox', { name: 'Time for set 2 of Bench Press' })).toHaveValue('45')
    expect(screen.queryByRole('textbox', { name: /^Reps/ })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /^Load/ })).toBeNull()
    cleanup()

    setup({}, {}, 'reps')
    expect(screen.getByRole('textbox', { name: /^Reps/ })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /^Load/ })).toBeNull()
  })

  it('reports edits with a patch and commits on blur', () => {
    const { onChange, onCommit } = setup()
    const reps = screen.getByRole('textbox', { name: 'Reps for set 2 of Bench Press' })

    fireEvent.change(reps, { target: { value: '12' } })
    fireEvent.blur(reps)

    expect(onChange).toHaveBeenCalledWith({ reps: '12' })
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('toggles completion and reflects it with aria-pressed', () => {
    const { onToggleComplete } = setup()
    const check = screen.getByRole('button', { name: 'Complete set 2 of Bench Press' })
    expect(check).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(check)
    expect(onToggleComplete).toHaveBeenCalledTimes(1)

    cleanup()
    setup({}, { completed: true })
    expect(screen.getByRole('button', { name: 'Complete set 2 of Bench Press' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('offers Delete set, Remove rest timer and the load sign toggle in the set menu', () => {
    const { onDelete, onToggleRest, onToggleLoadSign } = setup()
    openMenu()
    const menu = screen.getByRole('menu', { name: 'Set 2 options for Bench Press' })
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Toggle load sign (±)', 'Remove rest timer', 'Delete set'])

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Toggle load sign (±)' }))
    expect(onToggleLoadSign).toHaveBeenCalledTimes(1)

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove rest timer' }))
    expect(onToggleRest).toHaveBeenCalledTimes(1)

    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete set' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('offers Add rest timer when the set has no rest, and no sign toggle without load', () => {
    setup({}, { hasRest: false }, 'reps')
    openMenu()

    expect(screen.getByRole('menuitem', { name: 'Add rest timer' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /sign/ })).toBeNull()
  })

  it('links the error text to the inputs through aria-describedby', () => {
    setup({}, { error: 'Enter whole reps.' })

    const error = screen.getByRole('alert')
    expect(error).toHaveTextContent('Enter whole reps.')
    expect(screen.getByRole('textbox', { name: /^Reps/ })).toHaveAttribute('aria-describedby', error.id)
    expect(screen.getByRole('textbox', { name: /^Reps/ })).toHaveAttribute('aria-invalid', 'true')
  })

  it('disables inputs and the check and drops the menu when disabled', () => {
    setup({ disabled: true })

    expect(screen.getByRole('textbox', { name: /^Reps/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Complete set/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /options for/ })).toBeNull()
  })
})
