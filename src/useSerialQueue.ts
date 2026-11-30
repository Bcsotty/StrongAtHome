import { useCallback, useEffect, useRef } from 'react'

/**
 * A write queue with a generation guard. Tasks run one at a time in the order they were queued (blur-commit and
 * the complete toggle fire back to back and must not interleave). `invalidate()` starts a new generation: queued
 * tasks from older generations are skipped, and a running task can ask `isStale(gen)` before it applies its result.
 * Unmounting invalidates too. All returned functions are stable.
 *
 * `onError` receives a task's failure unless its generation is already stale; the queue keeps running afterwards.
 */
export function useSerialQueue(onError: (reason: unknown) => void) {
  const generationRef = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const errorHandler = useRef(onError)
  useEffect(() => { errorHandler.current = onError })

  const generation = useCallback(() => generationRef.current, [])
  const isStale = useCallback((gen: number) => gen !== generationRef.current, [])
  const invalidate = useCallback(() => { generationRef.current++ }, [])

  const enqueue = useCallback((task: (gen: number) => Promise<unknown>) => {
    const gen = generationRef.current
    const run = queue.current.then(async () => {
      if (gen !== generationRef.current) return
      try { await task(gen) } catch (reason) {
        if (gen === generationRef.current) errorHandler.current(reason)
      }
    })
    queue.current = run
    return run
  }, [])

  useEffect(() => invalidate, [invalidate])

  return { enqueue, invalidate, isStale, generation }
}
