import { expect, test, type Locator, type Page } from '@playwright/test'
import { addExercise, addSet, benchPress, completeToggles, exerciseCard, finishWorkout, goHome, loadField, logRepsSet, logTimedSet, plank, setField, startEmptyWorkout } from './helpers'
import { createTemplate, startFromPreview } from './uatHelpers'

/*
 * UAT-16: "Previous" shows, per set number, what was done in the most recent completed workout containing the exercise
 * (e.g. "+15 lb × 9", "9 reps", "1:30", or "—"). New rows prefill from that previous set, otherwise from the template
 * target. Starting from a template creates its target rows. Adding an exercise creates as many rows as last time (min 1).
 */

/**
 * The Previous value for set `set`: the text that follows that row's "Previous:" label. Anchored on the label because a
 * rest value (e.g. "1:30") is also a time string, so matching by format alone reads the rest as history.
 */
function previousCell(page: Page, exercise: string, set: number): Locator {
  // Each set row renders one `.set-previous` span, "Previous: <value>", in set order. Its "Previous:" label is a
  // visually hidden span inside it, so the value is the span's text minus that label. Callers compare the stripped text.
  return exerciseCard(page, exercise).locator('.set-previous').nth(set - 1)
}

/** Expects the Previous cell to hold `value` (e.g. "+15 kg × 9", "—"), comparing the text after the "Previous:" label. */
async function expectPrevious(cell: Locator, value: string | RegExp): Promise<void> {
  const label = /^Previous:\s*/
  await expect(cell).toHaveText(value instanceof RegExp ? new RegExp(`${label.source}(${value.source})$`) : new RegExp(`${label.source}${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))
}

/** Completes a workout with the given sets, so it becomes the most recent completed one for `exercise`. */
async function completeWithSets(page: Page, exercise: string, sets: Array<{ reps: string; load?: string }>): Promise<void> {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, exercise)
  for (const [index, set] of sets.entries()) {
    await logRepsSet(page, exercise, set, index + 1)
  }
  await finishWorkout(page)
}

test.describe('Previous values and prefill', () => {
  test('Previous shows the last completed set per row and the new rows prefill from it', async ({ page }) => {
    await completeWithSets(page, benchPress, [
      { reps: '9', load: '15' },
      { reps: '7', load: '20' },
    ])
    await goHome(page)
    await startEmptyWorkout(page)
    await addExercise(page, benchPress)

    // The previous workout's sets appear in the Previous column, one per row.
    await expectPrevious(previousCell(page, benchPress, 1), /(\+?15 (kg|lb)) × 9/)
    await expectPrevious(previousCell(page, benchPress, 2), /(\+?20 (kg|lb)) × 7/)

    // Row count matches last time (2), and the inputs are prefilled from the previous sets.
    await expect(completeToggles(page, benchPress)).toHaveCount(2)
    await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('9')
    await expect(loadField(page, benchPress, 1)).toHaveValue('15')
    await expect(setField(page, benchPress, 2, 'Reps')).toHaveValue('7')
    await expect(loadField(page, benchPress, 2)).toHaveValue('20')
  })

  test('a timed exercise shows its previous duration as m:ss', async ({ page }) => {
    await page.goto('/')
    await startEmptyWorkout(page)
    await addExercise(page, plank)
    await logTimedSet(page, plank, '90', 1)
    await finishWorkout(page)

    await goHome(page)
    await startEmptyWorkout(page)
    await addExercise(page, plank)
    await expectPrevious(previousCell(page, plank, 1), '1:30')
    await expect(setField(page, plank, 1, 'Time')).toHaveValue('1:30')
  })

  test('the row count for an added exercise is at least one when there is no previous session', async ({ page }) => {
    await page.goto('/')
    await startEmptyWorkout(page)
    await addExercise(page, benchPress)

    await expect(completeToggles(page, benchPress)).toHaveCount(1)
    await expectPrevious(previousCell(page, benchPress, 1), '—')
  })

  test('a template-started workout creates one row per template target, and the first row shows the target', async ({ page }) => {
    await createTemplate(page, {
      name: 'Push A',
      exercises: [{ name: benchPress, sets: [{ reps: '8', load: '50' }, { reps: '8', load: '50' }, { reps: '6', load: '55' }] }],
    })
    await startFromPreview(page, 'Push A')

    await expect(completeToggles(page, benchPress)).toHaveCount(3)
    await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('8')
    await expect(setField(page, benchPress, 3, 'Reps')).toHaveValue('6')
  })

  test('with no previous session, a template start falls back to the template target', async ({ page }) => {
    await createTemplate(page, {
      name: 'Plank block',
      exercises: [{ name: plank, sets: [{ seconds: '45' }, { seconds: '60' }] }],
    })
    await startFromPreview(page, 'Plank block')

    await expect(completeToggles(page, plank)).toHaveCount(2)
    await expect(setField(page, plank, 1, 'Time')).toHaveValue('0:45')
    await expect(setField(page, plank, 2, 'Time')).toHaveValue('1:00')
    await expectPrevious(previousCell(page, plank, 1), '—')
  })

  test('a template start uses the previous set at that index when one exists, otherwise the target', async ({ page }) => {
    // The previous session has only 2 sets, so the template's 3rd row must fall back to its target.
    await completeWithSets(page, benchPress, [
      { reps: '10', load: '40' },
      { reps: '9', load: '40' },
    ])
    await createTemplate(page, {
      name: 'Push B',
      exercises: [{ name: benchPress, sets: [{ reps: '8', load: '50' }, { reps: '8', load: '50' }, { reps: '6', load: '55' }] }],
    })
    await startFromPreview(page, 'Push B')

    await expect(completeToggles(page, benchPress)).toHaveCount(3)
    await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('10')
    await expect(setField(page, benchPress, 2, 'Reps')).toHaveValue('9')
    await expect(setField(page, benchPress, 3, 'Reps')).toHaveValue('6')
  })

  test('a partially completed previous session shows only its completed sets, and adds no row for the unfinished set', async ({ page }) => {
    await page.goto('/')
    await startEmptyWorkout(page)
    await addExercise(page, benchPress)
    await logRepsSet(page, benchPress, { reps: '9', load: '15' }, 1)
    await addSet(page, benchPress, 2)
    await logRepsSet(page, benchPress, { reps: '7', load: '20' }, 2)
    await addSet(page, benchPress, 3)
    // Set 3 is left incomplete on purpose: it must not appear as a previous value.
    await finishWorkout(page)

    await goHome(page)
    await startEmptyWorkout(page)
    await addExercise(page, benchPress)

    // The previous session completed 2 of its 3 sets, so the new exercise has 2 rows and 2 Previous values.
    await expect(completeToggles(page, benchPress)).toHaveCount(2)
    await expectPrevious(previousCell(page, benchPress, 1), /(\+?15 (kg|lb)) × 9/)
    await expectPrevious(previousCell(page, benchPress, 2), /(\+?20 (kg|lb)) × 7/)
    await expect(previousCell(page, benchPress, 3)).toHaveCount(0)
  })
})
