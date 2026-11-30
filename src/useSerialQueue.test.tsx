import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSerialQueue } from './useSerialQueue'

afterEach(cleanup)

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

describe('useSerialQueue', () => {
  it('runs tasks one at a time, in the order they were queued', async () => {
    const { result } = renderHook(() => useSerialQueue(() => undefined))
    const log: string[] = []
    const gate = deferred()
    void result.current.enqueue(async () => { log.push('a start'); await gate.promise; log.push('a end') })
    const second = result.current.enqueue(async () => { log.push('b') })
    await act(async () => { await Promise.resolve() })
    expect(log).toEqual(['a start'])
    gate.resolve()
    await act(async () => { await second })
    expect(log).toEqual(['a start', 'a end', 'b'])
  })

  it('hands each task the generation it was queued in', async () => {
    const { result } = renderHook(() => useSerialQueue(() => undefined))
    const seen: number[] = []
    await result.current.enqueue(async (gen) => { seen.push(gen) })
    expect(seen).toEqual([result.current.generation()])
  })

  it('skips queued tasks once invalidated, and reports older generations as stale', async () => {
    const { result } = renderHook(() => useSerialQueue(() => undefined))
    const gate = deferred()
    const first = vi.fn(async () => { await gate.promise })
    const second = vi.fn(async () => undefined)
    const before = result.current.generation()
    void result.current.enqueue(first)
    const queued = result.current.enqueue(second)
    await act(async () => { await Promise.resolve() })

    result.current.invalidate()
    expect(result.current.isStale(before)).toBe(true)
    expect(result.current.isStale(result.current.generation())).toBe(false)
    gate.resolve()
    await act(async () => { await queued })
    expect(first).toHaveBeenCalledOnce()
    expect(second).not.toHaveBeenCalled()
  })

  it('still runs tasks queued after an invalidation', async () => {
    const { result } = renderHook(() => useSerialQueue(() => undefined))
    result.current.invalidate()
    const task = vi.fn(async () => undefined)
    await result.current.enqueue(task)
    expect(task).toHaveBeenCalledOnce()
  })

  it('reports a failure to onError and keeps running later tasks', async () => {
    const onError = vi.fn()
    const { result } = renderHook(() => useSerialQueue(onError))
    const boom = new Error('boom')
    await result.current.enqueue(async () => { throw boom })
    const next = vi.fn(async () => undefined)
    await result.current.enqueue(next)
    expect(onError).toHaveBeenCalledExactlyOnceWith(boom)
    expect(next).toHaveBeenCalledOnce()
  })

  it('does not report a failure from a stale generation', async () => {
    const onError = vi.fn()
    const { result } = renderHook(() => useSerialQueue(onError))
    const gate = deferred()
    const failing = result.current.enqueue(async () => { await gate.promise; throw new Error('late') })
    await act(async () => { await Promise.resolve() })
    result.current.invalidate()
    gate.resolve()
    await failing
    expect(onError).not.toHaveBeenCalled()
  })

  it('uses the latest onError without changing the identity of enqueue', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { result, rerender } = renderHook(({ onError }) => useSerialQueue(onError), { initialProps: { onError: first } })
    const { enqueue } = result.current
    rerender({ onError: second })
    expect(result.current.enqueue).toBe(enqueue)
    await enqueue(async () => { throw new Error('x') })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it('invalidates in-flight work when unmounted', async () => {
    const { result, unmount } = renderHook(() => useSerialQueue(() => undefined))
    const gen = result.current.generation()
    const { isStale } = result.current
    unmount()
    expect(isStale(gen)).toBe(true)
  })
})
