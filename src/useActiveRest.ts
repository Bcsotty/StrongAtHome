import { useEffect, useMemo, useRef, useState } from 'react'
import { computeActiveRest, type ActiveRest } from './domain/restTimer'
import type { SetEntry, WorkoutExercise } from './domain/types'
import { onWorkoutChanged } from './workoutEvents'
import { readRestDeadline } from './workoutTimerStorage'

/**
 * The rest in progress and its end time, while it is still running at `now`.
 *
 * The rest is computed once per data change (the sets, the entries, or a deadline saved by the timer bar, which
 * announces itself through `onWorkoutChanged`), not on every clock tick. Only the comparison with the ticking `now`
 * is redone, so a workout with many sets does not rebuild its lookup maps four times a second.
 */
export function useActiveRest(sets: Record<string, SetEntry[]>, entries: WorkoutExercise[], entryKey: string, now: number): ActiveRest | undefined {
  const [deadlineVersion, setDeadlineVersion] = useState(0)
  useEffect(() => onWorkoutChanged(() => setDeadlineVersion((version) => version + 1)), [])
  const nowRef = useRef(now)
  nowRef.current = now

  const rest = useMemo(() => {
    const computedAt = nowRef.current
    try {
      return computeActiveRest({ entries, sets: Object.values(sets).flat(), now: computedAt, storedDeadline: (setId) => readRestDeadline(setId, computedAt) })
    } catch { return undefined }
    // `entryKey` stands in for `entries`, whose identity the container may rebuild every render.
  }, [sets, entryKey, deadlineVersion])
  return rest && rest.endsAt > now ? rest : undefined
}
