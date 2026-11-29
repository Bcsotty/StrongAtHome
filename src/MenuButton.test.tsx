import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MenuButton } from './MenuButton'

afterEach(cleanup)

function setup() {
  const onEdit = vi.fn()
  const onDelete = vi.fn()
  render(
    <>
      <button type="button">Outside</button>
      <MenuButton label="Actions for Push day" items={[{ label: 'Edit', onSelect: onEdit }, { label: 'Delete', onSelect: onDelete, destructive: true }]} />
    </>,
  )
  return { onEdit, onDelete, trigger: screen.getByRole('button', { name: 'Actions for Push day' }) }
}

describe('MenuButton', () => {
  it('is a collapsed menu button until it is pressed', () => {
    const { trigger } = setup()

    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens a menu of items, marks the button expanded and focuses the first item', () => {
    const { trigger } = setup()

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu', { name: 'Actions for Push day' })
    expect(menu).toBeVisible()
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit', 'Delete'])
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus()
  })

  it('closes on a second press of the button', () => {
    const { trigger } = setup()

    fireEvent.click(trigger)
    fireEvent.click(trigger)

    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes on Escape and returns focus to the button', () => {
    const { trigger } = setup()
    fireEvent.click(trigger)

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Edit' }), { key: 'Escape' })

    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('moves between items with the arrow keys, wrapping at both ends', () => {
    const { trigger } = setup()
    fireEvent.click(trigger)
    const edit = screen.getByRole('menuitem', { name: 'Edit' })
    const remove = screen.getByRole('menuitem', { name: 'Delete' })

    fireEvent.keyDown(edit, { key: 'ArrowDown' })
    expect(remove).toHaveFocus()
    fireEvent.keyDown(remove, { key: 'ArrowDown' })
    expect(edit).toHaveFocus()
    fireEvent.keyDown(edit, { key: 'ArrowUp' })
    expect(remove).toHaveFocus()
    fireEvent.keyDown(remove, { key: 'Home' })
    expect(edit).toHaveFocus()
    fireEvent.keyDown(edit, { key: 'End' })
    expect(remove).toHaveFocus()
  })

  it('runs the chosen action, closes the menu and leaves focus on the button', () => {
    const { trigger, onEdit, onDelete } = setup()
    fireEvent.click(trigger)

    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))

    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('closes when the user presses outside it', () => {
    const { trigger } = setup()
    fireEvent.click(trigger)

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))

    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes when focus tabs out of the menu', () => {
    const { trigger } = setup()
    fireEvent.click(trigger)

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Edit' }), { key: 'Tab' })

    expect(screen.queryByRole('menu')).toBeNull()
  })
})
