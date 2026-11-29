import { useEffect, useState } from 'react'
import { restTimerStorageKey, stopwatchStorageKey } from './domain/timers'
import type { SetEntry, WorkoutExercise } from './domain/types'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

interface StopwatchItem {
  workoutExerciseId: string
  label: string
  startedAt: number
}

interface TimerState {
  stopwatches: StopwatchItem[]
  restEndsAt?: number
  restLabel?: string
  restSetId?: string
}

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function latestSet(sets: SetEntry[]): SetEntry | undefined {
  return sets.sort((first, second) => second.createdAt.localeCompare(first.createdAt))[0]
}

export function ActiveTimerBanner({ repository = workoutRepository, onOpenWorkout }: {
  repository?: WorkoutRepository
  onOpenWorkout: () => void
}) {
  const [timers, setTimers] = useState<TimerState>({ stopwatches: [] })
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    let mounted = true
    const refresh = async () => {
      try {
        const workout = await repository.getActiveWorkout()
        if (!workout) {
          if (mounted) setTimers({ stopwatches: [] })
          return
        }
        const entries: WorkoutExercise[] = await repository.listWorkoutExercises(workout.id)
        const stopwatches: StopwatchItem[] = []
        const sets = (await Promise.all(entries.map((entry) => repository.listSets(entry.id)))).flat()
        for (const entry of entries) {
          const startedAt = Number(localStorage.getItem(stopwatchStorageKey(entry.id)))
          if (Number.isFinite(startedAt) && startedAt > 0) {
            stopwatches.push({ workoutExerciseId: entry.id, label: entry.exerciseNameSnapshot, startedAt })
          }
        }
        const lastSet = latestSet(sets)
        const lastExercise = lastSet ? entries.find((entry) => entry.id === lastSet.workoutExerciseId) : undefined
        const restSeconds = lastSet?.restSecondsAfter ?? lastExercise?.defaultRestSeconds
        let restDeadline = lastSet && restSeconds && restSeconds > 0
          ? Date.parse(lastSet.createdAt) + restSeconds * 1000
          : undefined
        if (lastSet && restDeadline !== undefined) {
          const storedDeadline = Number(localStorage.getItem(restTimerStorageKey(lastSet.id)))
          if (Number.isFinite(storedDeadline) && storedDeadline > 0) restDeadline = storedDeadline
          if (restDeadline <= Date.now()) localStorage.removeItem(restTimerStorageKey(lastSet.id))
        }
        if (mounted) {
          setNow(Date.now())
          setTimers({
            stopwatches,
            restEndsAt: restDeadline && restDeadline > Date.now() ? restDeadline : undefined,
            restLabel: lastExercise?.exerciseNameSnapshot,
            restSetId: lastSet?.id,
          })
        }
      } catch {
        // Timer visibility is best-effort; do not interrupt workout capture if storage is unavailable.
      }
    }

    void refresh()
    const interval = window.setInterval(() => { void refresh() }, 1000)
    return () => {
      mounted = false
      window.clearInterval(interval)
    }
  }, [repository])

  useEffect(() => {
    if (!timers.stopwatches.length && timers.restEndsAt === undefined) return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [timers.restEndsAt, timers.stopwatches.length])

  if (!timers.stopwatches.length && timers.restEndsAt === undefined) return null

  function adjustRestTimer(seconds: number) {
    if (!timers.restSetId || timers.restEndsAt === undefined) return
    const deadline = seconds === 0 ? Date.now() : timers.restEndsAt + seconds * 1000
    try { localStorage.setItem(restTimerStorageKey(timers.restSetId), deadline.toString()) } catch { /* best effort */ }
    setTimers((current) => ({ ...current, restEndsAt: seconds === 0 ? undefined : deadline }))
  }

  return (
    <aside className="global-active-timers" aria-label="Active workout timers" aria-live="polite">
      <div className="global-timer-items">
        {timers.stopwatches.map((timer) => (
          <div className="global-timer-item stopwatch-item" key={timer.workoutExerciseId}>
            <span className="global-timer-label">STOPWATCH · {timer.label}</span>
            <strong>{formatTimer(Math.max(0, Math.floor((now - timer.startedAt) / 1000)))}</strong>
          </div>
        ))}
        {timers.restEndsAt !== undefined && (
          <div className="global-timer-item rest-item">
            <span className="global-timer-label">REST · {timers.restLabel ?? 'Between sets'}</span>
            <strong>{formatTimer(Math.max(0, Math.ceil((timers.restEndsAt - now) / 1000)))}</strong>
            <div className="global-rest-actions">
              <button type="button" aria-label="Skip rest timer" onClick={() => adjustRestTimer(0)}>Skip</button>
              <button type="button" aria-label="Add 15 seconds to rest timer" onClick={() => adjustRestTimer(15)}>+15s</button>
            </div>
          </div>
        )}
      </div>
      <button type="button" className="global-timer-open" onClick={onOpenWorkout}>Workout</button>
    </aside>
  )
}
