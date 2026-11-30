import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StorageBlockedBanner } from './StorageBlockedBanner'
import { dismissStorageBlocked, reportStorageError, useStorageBlocked } from './storageErrors'
import { DatabaseBlockedError } from './storage/database'

const MESSAGE = 'Strong at Home is open in another tab. Close other tabs or reload to finish updating.'

afterEach(() => {
  cleanup()
  act(() => dismissStorageBlocked())
})

describe('storage error reporting', () => {
  it('exposes the blocked message to subscribers once a DatabaseBlockedError is reported', () => {
    const { result } = renderHook(() => useStorageBlocked())
    expect(result.current.message).toBeUndefined()
    act(() => reportStorageError(new DatabaseBlockedError()))
    expect(result.current.message).toBe(MESSAGE)
  })

  it('ignores unrelated errors so screens keep their own messages', () => {
    const { result } = renderHook(() => useStorageBlocked())
    act(() => {
      reportStorageError(new Error('boom'))
      reportStorageError('nope')
      reportStorageError(undefined)
    })
    expect(result.current.message).toBeUndefined()
  })

  it('shows a report that happened before the subscriber mounted', () => {
    reportStorageError(new DatabaseBlockedError())
    const { result } = renderHook(() => useStorageBlocked())
    expect(result.current.message).toBe(MESSAGE)
  })

  it('dismiss clears it, and a later report shows it again', () => {
    const { result } = renderHook(() => useStorageBlocked())
    act(() => reportStorageError(new DatabaseBlockedError()))
    act(() => result.current.dismiss())
    expect(result.current.message).toBeUndefined()
    act(() => reportStorageError(new DatabaseBlockedError()))
    expect(result.current.message).toBe(MESSAGE)
  })
})

describe('StorageBlockedBanner', () => {
  it('renders nothing until storage is blocked', () => {
    const { container } = render(<StorageBlockedBanner />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows an alert with the message, a Reload button and a dismiss button', () => {
    const reload = vi.fn()
    render(<StorageBlockedBanner reload={reload} />)
    act(() => reportStorageError(new DatabaseBlockedError()))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(MESSAGE)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
