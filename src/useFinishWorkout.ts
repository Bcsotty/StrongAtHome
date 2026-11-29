import { useCallback } from 'react'
import type { ConfirmOptions } from './ConfirmDialog'
import type { Workout } from './domain/types'
import { NoCompletedSetsError, type WorkoutRepository } from './storage/repository'

export type FinishOutcome =
  | { kind: 'finished'; workout: Workout; discardedSetCount: number; removedExerciseCount: number }
  | { kind: 'discarded' }
  | { kind: 'cancelled' }
  | { kind: 'blocked'; message: string }

export interface UseFinishWorkoutOptions {
  repository: WorkoutRepository
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const plural = (count: number) => `${count} incomplete ${count === 1 ? 'set' : 'sets'}`

/**
 * Finish and cancel flows for the active workout. Finishing never asks the user to enter values:
 * unchecked sets are discarded after a confirmation, and a workout with nothing checked can be discarded whole.
 * Repository errors other than NoCompletedSetsError propagate so the caller can show its own message.
 */
export function useFinishWorkout({ repository, confirm }: UseFinishWorkoutOptions) {
  const discardWholeWorkout = useCallback(async (workout: Workout): Promise<FinishOutcome> => {
    const discard = await confirm({
      title: 'No completed sets',
      message: 'None of this workout\'s sets are checked off. Discard the whole workout?',
      confirmLabel: 'Discard workout',
      destructive: true,
    })
    if (!discard) return { kind: 'cancelled' }
    await repository.deleteWorkout(workout.id)
    return { kind: 'discarded' }
  }, [confirm, repository])

  const finish = useCallback(async (workout: Workout, { blockedReason }: { blockedReason?: string }): Promise<FinishOutcome> => {
    if (blockedReason) return { kind: 'blocked', message: blockedReason }
    const { completed, incomplete } = await repository.countIncompleteSets(workout.id)
    if (completed === 0) return discardWholeWorkout(workout)

    const confirmed = await confirm(incomplete > 0
      ? {
        title: `Finish with ${plural(incomplete)}?`,
        message: 'Unchecked sets will be discarded. Exercises with no completed sets are removed.',
        confirmLabel: 'Discard and finish',
      }
      : {
        title: 'Finish this workout?',
        message: 'Your workout will be saved to this device and marked as complete.',
        confirmLabel: 'Finish workout',
      })
    if (!confirmed) return { kind: 'cancelled' }

    try {
      return { kind: 'finished', ...await repository.finishWorkout(workout.id) }
    } catch (reason) {
      if (reason instanceof NoCompletedSetsError) return discardWholeWorkout(workout)
      throw reason
    }
  }, [confirm, discardWholeWorkout, repository])

  const cancelWorkout = useCallback(async (workout: Workout): Promise<boolean> => {
    const confirmed = await confirm({
      title: 'Cancel this workout?',
      message: 'All sets in this workout will be deleted.',
      confirmLabel: 'Cancel workout',
      destructive: true,
    })
    if (!confirmed) return false
    await repository.deleteWorkout(workout.id)
    return true
  }, [confirm, repository])

  return { finish, cancelWorkout }
}
