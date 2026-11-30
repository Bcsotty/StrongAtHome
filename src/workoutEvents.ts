const bus = new EventTarget()
const CHANGED = 'workout-changed'

/** Tells timer trackers that the active workout's sets changed (a set was checked, unchecked, deleted, ...). */
export function notifyWorkoutChanged(): void {
  bus.dispatchEvent(new Event(CHANGED))
}

/** Subscribes to `notifyWorkoutChanged`; returns the unsubscribe function. */
export function onWorkoutChanged(callback: () => void): () => void {
  bus.addEventListener(CHANGED, callback)
  return () => bus.removeEventListener(CHANGED, callback)
}
