import { useEffect, useRef, useState } from 'react'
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

// Identity differs from every state produced by refresh(), so the first real result can be told apart.
const EMPTY_TIMERS: TimerState = { stopwatches: [] }

function spokenDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  const parts = []
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`)
  if (rest > 0 || minutes === 0) parts.push(`${rest} ${rest === 1 ? 'second' : 'seconds'}`)
  return parts.join(' ')
}

function latestSet(sets: SetEntry[]): SetEntry | undefined {
  return sets.sort((first, second) => second.createdAt.localeCompare(first.createdAt))[0]
}

export function ActiveTimerBanner({ repository = workoutRepository, onOpenWorkout }: {
  repository?: WorkoutRepository
  onOpenWorkout: () => void
}) {
  const [timers, setTimers] = useState<TimerState>(EMPTY_TIMERS)
  const [now, setNow] = useState(Date.now())
  // Screen-reader text for state changes only. The ticking display below is deliberately not a live region.
  const [announcement, setAnnouncement] = useState('')
  const previousTimers = useRef<TimerState | undefined>(undefined)
  const restSkipped = useRef(false)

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

  useEffect(() => {
    if (timers === EMPTY_TIMERS) return
    const previous = previousTimers.current
    previousTimers.current = timers
    // Do not announce timers that were already running when the app opened.
    if (!previous) return
    const messages: string[] = []
    for (const timer of timers.stopwatches) {
      if (!previous.stopwatches.some((item) => item.workoutExerciseId === timer.workoutExerciseId)) messages.push(`Stopwatch started for ${timer.label}`)
    }
    for (const timer of previous.stopwatches) {
      if (!timers.stopwatches.some((item) => item.workoutExerciseId === timer.workoutExerciseId)) messages.push(`Stopwatch stopped for ${timer.label}`)
    }
    const label = timers.restLabel ?? 'between sets'
    if (timers.restEndsAt !== undefined && (previous.restEndsAt === undefined || previous.restSetId !== timers.restSetId)) {
      restSkipped.current = false
      messages.push(`Rest started for ${label}, ${spokenDuration((timers.restEndsAt - Date.now()) / 1000)}`)
    } else if (timers.restEndsAt === undefined && previous.restEndsAt !== undefined) {
      if (!restSkipped.current) messages.push(`Rest finished for ${previous.restLabel ?? 'between sets'}`)
      restSkipped.current = false
    }
    if (messages.length > 0) setAnnouncement(messages.join('. '))
  }, [timers])

  function adjustRestTimer(seconds: number) {
    if (!timers.restSetId || timers.restEndsAt === undefined) return
    const deadline = seconds === 0 ? Date.now() : timers.restEndsAt + seconds * 1000
    try { localStorage.setItem(restTimerStorageKey(timers.restSetId), deadline.toString()) } catch { /* best effort */ }
    restSkipped.current = seconds === 0
    setAnnouncement(seconds === 0 ? 'Rest skipped' : `Rest extended by ${seconds} seconds, ${spokenDuration((deadline - Date.now()) / 1000)} remaining`)
    setTimers((current) => ({ ...current, restEndsAt: seconds === 0 ? undefined : deadline }))
  }

  const hasTimers = timers.stopwatches.length > 0 || timers.restEndsAt !== undefined

  return (
    <>
    <div className="sr-only" role="status">{announcement}</div>
    {hasTimers && <aside className="global-active-timers" aria-label="Active workout timers">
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
    </aside>}
    </>
  )
}
