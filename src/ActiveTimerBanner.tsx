import { useEffect, useRef, useState } from 'react'
import './timerBar.css'
import { formatClock } from './domain/clock'
import { computeActiveRest, spentDeadlineSetIds, type ActiveRest } from './domain/restTimer'
import { displayWorkoutName } from './domain/workoutNames'
import type { WorkoutExercise } from './domain/types'
import { alertRestFinished, installRestAudioUnlock } from './restAlerts'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import { notifyWorkoutChanged, onWorkoutChanged } from './workoutEvents'
import { clearRestDeadline, pruneRestDeadlines, readRestDeadline, readStopwatch, writeRestDeadline } from './workoutTimerStorage'

interface StopwatchItem {
  workoutExerciseId: string
  label: string
  startedAt: number
}

interface TimerState {
  workoutId?: string
  workoutName?: string
  workoutStartedAt?: number
  stopwatches: StopwatchItem[]
  rest?: ActiveRest
}

// Identity differs from every state produced by refresh(), so the first real result can be told apart.
const EMPTY_TIMERS: TimerState = { stopwatches: [] }
const WORKOUT_PAGE = 'Workout'
/** Without a signal, IndexedDB is re-read at most this often. The display itself ticks from the wall clock. */
const SAFETY_NET_MS = 5_000
/** Browsers fire a timeout longer than 2^31-1 ms immediately, so no timer is scheduled further out than this. */
const MAX_TIMEOUT_MS = 60_000

function spokenDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  const parts = []
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`)
  if (rest > 0 || minutes === 0) parts.push(`${rest} ${rest === 1 ? 'second' : 'seconds'}`)
  return parts.join(' ')
}

/**
 * Tracks the in-progress workout's timers on every page and raises the rest-finished cue and notification.
 * The visible bar is only rendered away from the Workout page; the tracking and alerts always run.
 */
export function ActiveTimerBanner({ repository = workoutRepository, activePage, onOpenWorkout }: {
  repository?: WorkoutRepository
  activePage: string
  onOpenWorkout: () => void
}) {
  const [timers, setTimers] = useState<TimerState>(EMPTY_TIMERS)
  const [now, setNow] = useState(Date.now())
  // Screen-reader text for state changes only. The ticking display below is deliberately not a live region.
  const [announcement, setAnnouncement] = useState('')
  const previousTimers = useRef<TimerState | undefined>(undefined)
  const restSkipped = useRef(false)

  useEffect(() => installRestAudioUnlock(), [])

  useEffect(() => {
    let mounted = true
    let deadlineTimer: number | undefined
    let latestRead = 0
    let pruned = false
    // Re-reads IndexedDB. It runs on mount, on visibility, on a workout-changed signal, at a rest's deadline and as a
    // slow safety net, never on every display tick; a read that was overtaken by a newer one is dropped.
    const refresh = async () => {
      const read = ++latestRead
      try {
        window.clearTimeout(deadlineTimer)
        const workout = await repository.getActiveWorkout()
        const entries: WorkoutExercise[] = workout ? await repository.listWorkoutExercises(workout.id) : []
        const sets = (await Promise.all(entries.map((entry) => repository.listSets(entry.id)))).flat()
        if (!mounted || read !== latestRead) return
        if (!pruned) {
          pruned = true
          pruneRestDeadlines(new Set(sets.map((set) => set.id)))
        }
        if (!workout) {
          setTimers({ stopwatches: [] })
          return
        }
        const current = Date.now()
        const stopwatches: StopwatchItem[] = []
        for (const entry of entries) {
          const startedAt = readStopwatch(entry.id, current)
          if (startedAt !== undefined) stopwatches.push({ workoutExerciseId: entry.id, label: entry.exerciseNameSnapshot, startedAt })
        }
        const input = { entries, sets, now: current, storedDeadline: (setId: string) => readRestDeadline(setId, current) }
        const rest = computeActiveRest(input)
        for (const setId of spentDeadlineSetIds(input)) clearRestDeadline(setId)
        setNow(current)
        setTimers({ workoutId: workout.id, workoutName: displayWorkoutName(workout), workoutStartedAt: Date.parse(workout.startedAt), stopwatches, rest })
        // Re-check right at the deadline so the cue is not up to a second late. The delay is capped (and re-armed by the
        // next read) because browsers fire an oversized timeout immediately.
        if (rest) deadlineTimer = window.setTimeout(() => { void refresh() }, Math.min(Math.max(0, rest.endsAt - current) + 25, MAX_TIMEOUT_MS))
      } catch {
        // Timer visibility is best-effort; do not interrupt workout capture if storage is unavailable.
      }
    }
    // A timer that was throttled or suspended in the background is recomputed from wall-clock deadlines on return.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    const onChanged = () => { void refresh() }

    void refresh()
    const interval = window.setInterval(() => { void refresh() }, SAFETY_NET_MS)
    document.addEventListener('visibilitychange', onVisible)
    const unsubscribe = onWorkoutChanged(onChanged)
    return () => {
      mounted = false
      window.clearInterval(interval)
      window.clearTimeout(deadlineTimer)
      document.removeEventListener('visibilitychange', onVisible)
      unsubscribe()
    }
  }, [repository])

  const hasWorkout = timers.workoutId !== undefined
  useEffect(() => {
    if (!hasWorkout) return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [hasWorkout])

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
    const { rest } = timers
    const before = previous.rest
    if (rest && (!before || before.setId !== rest.setId)) {
      restSkipped.current = false
      messages.push(`Rest started for ${rest.label}, ${spokenDuration((rest.endsAt - Date.now()) / 1000)}`)
    } else if (!rest && before) {
      // Only a countdown that actually reached 0 in this workout is "finished": not a skip, an unchecked set, or a finished workout.
      const ranOut = previous.workoutId === timers.workoutId && !restSkipped.current && before.endsAt <= Date.now()
      if (ranOut) {
        messages.push(`Rest finished for ${before.label}`)
        alertRestFinished(before, Date.now())
      }
      restSkipped.current = false
    }
    if (messages.length > 0) setAnnouncement(messages.join('. '))
  }, [timers])

  function adjustRestTimer(seconds: number) {
    const { rest } = timers
    if (!rest) return
    const deadline = seconds === 0 ? Date.now() : rest.endsAt + seconds * 1000
    writeRestDeadline(rest.setId, deadline)
    // Lets the workout screen pick up the new deadline for its own countdown.
    notifyWorkoutChanged()
    restSkipped.current = seconds === 0
    setAnnouncement(seconds === 0 ? 'Rest skipped' : `Rest extended by ${seconds} seconds, ${spokenDuration((deadline - Date.now()) / 1000)} remaining`)
    setTimers((current) => ({ ...current, rest: seconds === 0 ? undefined : { ...rest, endsAt: deadline, totalSeconds: rest.totalSeconds + seconds } }))
  }

  const showBar = hasWorkout && activePage !== WORKOUT_PAGE
  const barRef = useRef<HTMLElement>(null)

  // Reserve room at the end of the page for the fixed bar, using its measured height (it grows with stopwatches and rest).
  useEffect(() => {
    const root = document.documentElement
    const bar = barRef.current
    if (!showBar || !bar) return
    const measure = () => root.style.setProperty('--timer-bar-height', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    measure()
    root.classList.add('has-timer-bar')
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(bar)
    return () => {
      observer?.disconnect()
      root.classList.remove('has-timer-bar')
      root.style.removeProperty('--timer-bar-height')
    }
  }, [showBar])

  const { rest, workoutName = '' } = timers
  const elapsed = formatClock((timers.workoutStartedAt ? now - timers.workoutStartedAt : 0) / 1000)

  return (
    <>
    <div className="sr-only" role="status">{announcement}</div>
    {showBar && <aside className="timer-bar" ref={barRef} aria-label="Active workout timers">
      <button type="button" className="timer-bar-open" aria-label={`Open workout ${workoutName}`} onClick={onOpenWorkout} />
      <div className="timer-bar-body">
        <div className="timer-bar-head">
          <span className="timer-bar-name">{workoutName}</span>
          <strong className="timer-bar-elapsed">{elapsed}</strong>
          <span className="timer-bar-chevron" aria-hidden="true">›</span>
        </div>
        {timers.stopwatches.map((timer) => (
          <div className="timer-bar-item" key={timer.workoutExerciseId}>
            <span className="timer-bar-label">STOPWATCH · {timer.label}</span>
            <strong>{formatClock(Math.max(0, Math.floor((now - timer.startedAt) / 1000)))}</strong>
          </div>
        ))}
        {rest && (
          <div className="timer-bar-item timer-bar-rest">
            <span className="timer-bar-label">REST · {rest.label}</span>
            <strong>{formatClock(Math.max(0, Math.ceil((rest.endsAt - now) / 1000)))}</strong>
            <div className="timer-bar-actions">
              <button type="button" aria-label="Skip rest timer" onClick={() => adjustRestTimer(0)}>Skip</button>
              <button type="button" aria-label="Add 15 seconds to rest timer" onClick={() => adjustRestTimer(15)}>+15s</button>
            </div>
          </div>
        )}
      </div>
    </aside>}
    </>
  )
}
