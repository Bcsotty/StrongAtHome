import { useEffect, useState } from 'react'
import { useConfirm } from './ConfirmDialog'
import type { Exercise, WorkoutExercise } from './domain/types'
import { ExercisePicker } from './ExercisePicker'
import { ExerciseSetCard } from './ExerciseSetCard'
import { latestStatus, useStatusMessage } from './statusMessage'
import { workoutRepository, type WorkoutRepository } from './storage/repository'
import { messageOf, useActiveWorkout } from './useActiveWorkout'
import { useFinishWorkout } from './useFinishWorkout'
import { useWorkoutSets } from './useWorkoutSets'
import { WorkoutDetailsSheet } from './WorkoutDetailsSheet'
import { CancelWorkoutButton, WorkoutHeader } from './WorkoutHeader'

const TICK_MS = 250
const RUNNING_STOPWATCH_REASON = 'Stop the running stopwatch before finishing this workout.'
const FINISHED_MESSAGE = 'Workout finished and saved on this device.'

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function discardNote(sets: number, exercises: number): string {
  const parts = [
    sets > 0 && `${plural(sets, 'incomplete set was', 'incomplete sets were')} discarded`,
    exercises > 0 && `${plural(exercises, 'exercise without completed sets was', 'exercises without completed sets were')} removed`,
  ].filter(Boolean)
  return parts.length ? `${parts.join(' and ')}.` : ''
}

/** The active-workout screen: sticky header, one compact card per exercise, the add-exercises picker and the finish/cancel flows. */
export function WorkoutLogger({ repository = workoutRepository, onExit }: {
  repository?: WorkoutRepository
  onExit: () => void
}) {
  const active = useActiveWorkout(repository)
  const { workout, entries, unit, defaultRestSeconds } = active
  const workoutId = workout?.id
  const finished = workout?.completedAt !== undefined
  const { confirm, prompt, dialog } = useConfirm()
  const { finish, cancelWorkout } = useFinishWorkout({ repository, confirm })
  const [now, setNow] = useState(() => Date.now())
  const { status: localStatus, announce: setMessage } = useStatusMessage()
  const [finishNote, setFinishNote] = useState('')
  const [finishing, setFinishing] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [setsReady, setSetsReady] = useState(false)
  const sets = useWorkoutSets({ repository, workout, entries, unit, defaultRestSeconds, now })

  // Only the first load shows a placeholder; exercises added later fill in place instead of flashing.
  useEffect(() => { if (workoutId && !sets.loading) setSetsReady(true) }, [workoutId, sets.loading])

  // The dashboard on Home is the only place to start a workout; with none active there is nothing to show here.
  useEffect(() => {
    if (!active.loading && !workout && !active.loadError) onExit()
  }, [active.loading, workout, active.loadError, onExit])

  const ticking = workoutId !== undefined && !finished
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const interval = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(interval)
  }, [ticking])

  async function finishWorkout() {
    if (!workout || finishing) return
    setFinishing(true)
    setMessage('')
    try {
      const outcome = await finish(workout, { blockedReason: sets.hasRunningStopwatch ? RUNNING_STOPWATCH_REASON : undefined })
      if (outcome.kind === 'discarded') { onExit(); return }
      if (outcome.kind === 'blocked') setMessage(outcome.message)
      if (outcome.kind !== 'finished') return
      active.setWorkout(outcome.workout)
      setMessage(FINISHED_MESSAGE)
      setFinishNote(discardNote(outcome.discardedSetCount, outcome.removedExerciseCount))
      // Finishing deleted the unchecked sets and any exercise left without a completed one.
      await Promise.all((await active.refreshEntries()).map((entry) => sets.reloadEntry(entry.id)))
    } catch (reason) {
      setMessage(messageOf(reason, 'Could not finish the workout. Your current session is still saved.'))
    } finally {
      setFinishing(false)
    }
  }

  async function cancelCurrentWorkout() {
    if (!workout) return
    try {
      if (await cancelWorkout(workout)) onExit()
    } catch (reason) {
      setMessage(messageOf(reason, 'Could not cancel this workout.'))
    }
  }

  async function saveAsTemplate() {
    if (!workout) return
    if (entries.length === 0) { setMessage('Add an exercise before saving this workout as a template.'); return }
    const name = await prompt({ title: 'Save as template', message: 'Name this workout template so you can start it again later.', label: 'Template name', defaultValue: workout.name?.trim() || 'Workout template', confirmLabel: 'Save template' })
    if (!name?.trim()) return
    try {
      const template = await repository.createTemplateFromWorkout(workout.id, name)
      setMessage(`Template “${template.name}” saved.`)
    } catch (reason) {
      setMessage(messageOf(reason, 'Could not save this workout as a template.'))
    }
  }

  async function removeExercise(entry: WorkoutExercise) {
    if (!await confirm({ title: `Remove ${entry.exerciseNameSnapshot}?`, message: 'The exercise and all of its sets will be removed from this workout.', confirmLabel: 'Remove exercise', destructive: true })) return
    setMessage(await active.removeEntry(entry) ?? '')
  }

  async function moveExercise(entry: WorkoutExercise, direction: -1 | 1) {
    setMessage(await active.moveEntry(entry, direction) ?? '')
  }

  async function addExercises(selected: Exercise[]) {
    setMessage('')
    setMessage(await active.addExercises(selected) ?? '')
  }

  // Whichever of the set-row status and the screen's own message came last; the id changes on a repeat, so the node below remounts and is announced again.
  const message = latestStatus(sets.status, localStatus)

  if (active.loading) return <section className="workout-view"><p className="catalog-empty">Loading workout…</p></section>

  if (!workout) {
    return (
      <section className="workout-view">
        {active.loadError
          ? <><p className="catalog-error" role="alert">{active.loadError}</p><button className="back-link" type="button" onClick={onExit}>← Home</button></>
          : <p className="catalog-empty" role="status">Opening Home…</p>}
      </section>
    )
  }

  const endMs = workout.completedAt ? Date.parse(workout.completedAt) : now
  const elapsedSeconds = Math.max(0, Math.floor((endMs - Date.parse(workout.startedAt)) / 1000))

  return (
    <section className="workout-view" aria-labelledby="workout-title">
      <WorkoutHeader
        workout={workout}
        finished={finished}
        elapsedSeconds={elapsedSeconds}
        finishDisabled={finishing}
        onFinish={() => void finishWorkout()}
        onEditDetails={() => setDetailsOpen(true)}
        onSaveAsTemplate={() => void saveAsTemplate()}
        onCancelWorkout={() => void cancelCurrentWorkout()}
      />
      <button className="back-link" type="button" onClick={onExit}>← Home</button>

      {!setsReady ? <p className="catalog-empty">Loading sets…</p> : entries.length === 0 ? (
        <div className="catalog-empty-state"><span className="empty-glyph" aria-hidden="true">＋</span><h2>No exercises yet</h2><p>Add movements from your library to begin logging sets.</p></div>
      ) : entries.map((entry, index) => (
        <ExerciseSetCard
          key={entry.id}
          exerciseName={entry.exerciseNameSnapshot}
          mode={entry.measurementModeSnapshot}
          unit={unit}
          index={index}
          count={entries.length}
          rows={sets.rowsFor(entry.id)}
          defaultRestSeconds={entry.defaultRestSeconds ?? defaultRestSeconds}
          finished={finished}
          stopwatch={sets.stopwatchFor(entry.id)}
          onMove={(direction) => void moveExercise(entry, direction)}
          onRemove={() => void removeExercise(entry)}
          {...sets.handlersFor(entry)}
        />
      ))}

      {!finished && (
        <div className="add-workout-exercise">
          <button type="button" className="secondary-action add-exercises-button" onClick={() => setPickerOpen(true)}>Add exercises</button>
        </div>
      )}

      <div role="status">
        {message?.text && <p key={message.id} className="workout-message">{message.text}</p>}
        {finished && finishNote && <p className="workout-message">{finishNote}</p>}
      </div>

      {!finished && <CancelWorkoutButton onCancel={() => void cancelCurrentWorkout()} />}

      {pickerOpen && (
        <ExercisePicker repository={repository} disabledExerciseIds={[...entries.map((entry) => entry.exerciseId), ...active.addingExerciseIds]} onAdd={(exercises) => void addExercises(exercises)} onClose={() => setPickerOpen(false)} />
      )}
      {detailsOpen && (
        <WorkoutDetailsSheet
          repository={repository}
          workout={workout}
          defaultRestSeconds={defaultRestSeconds}
          onSaved={(saved, rest) => { active.setWorkout(saved); active.setDefaultRestSeconds(rest); setMessage('Workout details saved.') }}
          onClose={() => setDetailsOpen(false)}
        />
      )}
      {dialog}
    </section>
  )
}
