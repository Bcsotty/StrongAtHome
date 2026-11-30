import { useCallback, useState } from 'react'

/** A polite status message. Each announcement gets a new, larger `id`, so repeating the same text is still a new event. */
export interface StatusEvent {
  text: string
  id: number
}

let lastId = 0

/** Call from event handlers and effects, not while rendering. */
export const statusEvent = (text: string): StatusEvent => ({ text, id: ++lastId })

/** The most recent of several status events (ids are shared across all callers, so they order across hooks). */
export function latestStatus(...events: Array<StatusEvent | undefined>): StatusEvent | undefined {
  return events.reduce<StatusEvent | undefined>((latest, event) => event && (!latest || event.id > latest.id) ? event : latest, undefined)
}

/** Holds the last status event. `announce('')` is a new event that clears the message; `clear()` just forgets it. */
export function useStatusMessage() {
  const [status, setStatus] = useState<StatusEvent>()
  const announce = useCallback((text: string) => setStatus(statusEvent(text)), [])
  const clear = useCallback(() => setStatus(undefined), [])
  return { status, announce, clear }
}
