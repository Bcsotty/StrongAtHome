import { useSyncExternalStore } from 'react'

/**
 * App-level channel for the one storage failure users can act on: the database is blocked by another
 * tab. Kept free of storage imports so `storage/database.ts` can report into it without a cycle.
 */
const events = new EventTarget()
const CHANGE = 'change'
let blockedMessage: string | undefined

function isBlockedError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'DatabaseBlockedError'
}

function setBlockedMessage(message: string | undefined) {
  if (blockedMessage === message) return
  blockedMessage = message
  events.dispatchEvent(new Event(CHANGE))
}

/** Call with any storage error; only a blocked-database error is surfaced, everything else is ignored. */
export function reportStorageError(error: unknown): void {
  if (isBlockedError(error)) setBlockedMessage(error.message)
}

export function dismissStorageBlocked(): void {
  setBlockedMessage(undefined)
}

export function getStorageBlockedMessage(): string | undefined {
  return blockedMessage
}

function subscribe(onChange: () => void) {
  events.addEventListener(CHANGE, onChange)
  return () => events.removeEventListener(CHANGE, onChange)
}

export function useStorageBlocked(): { message: string | undefined; dismiss: () => void } {
  const message = useSyncExternalStore(subscribe, getStorageBlockedMessage, getStorageBlockedMessage)
  return { message, dismiss: dismissStorageBlocked }
}
