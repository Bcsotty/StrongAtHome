import { useCallback, useRef, useState } from 'react'

export type ById<T> = Record<string, T>

/**
 * State that is also readable synchronously: `ref.current` reflects an update as soon as `update` returns, so event
 * handlers that run back to back (change then blur) and async continuations never see a stale render's value.
 */
export function useLive<T>(initial: T) {
  const [value, setValue] = useState(initial)
  const ref = useRef(value)
  const update = useCallback((change: (current: T) => T) => {
    ref.current = change(ref.current)
    setValue(ref.current)
  }, [])
  return [value, ref, update] as const
}

/** A copy of `record` without `key`, or `record` itself when the key is absent. */
export function without<T>(record: ById<T>, key: string): ById<T> {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

/** The entries of `record` whose key passes `keep`, or `record` itself when none are dropped. */
export function keepKeys<T>(record: ById<T>, keep: (key: string) => boolean): ById<T> {
  const keys = Object.keys(record)
  const kept = keys.filter(keep)
  return kept.length === keys.length ? record : Object.fromEntries(kept.map((key) => [key, record[key]]))
}
