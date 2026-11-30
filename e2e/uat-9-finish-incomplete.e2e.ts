import { expect, test } from '@playwright/test'
import { addExercise, addSet, benchPress, completeToggles, finishButton, goHome, loggedSets, logRepsSet, openFirstHistoryWorkout, plank, setField, startEmptyWorkout, workoutTitle } from './helpers'
import { expectNoWorkoutCreated } from './uatHelpers'

/*
 * UAT-9: finishing with unchecked sets asks first. Confirming discards the incomplete sets and removes exercises that
 * have no completed set. Cancel leaves the workout unchanged. With no completed sets, the dialog offers to discard the
 * whole workout. The app never forces values, and finishing is blocked while a stopwatch runs.
 */

test('confirming discards incomplete sets and removes exercises with no completed set', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await addSet(page, benchPress, 2)
  await setField(page, benchPress, 2, 'Reps').fill('6')
  await addExercise(page, plank)

  await finishButton(page).click()
  const dialog = page.getByRole('dialog', { name: /^Finish with 2 incomplete sets?\?$/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard and finish', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()

  await openFirstHistoryWorkout(page)
  // Positive control first, so the absence checks below cannot pass on an empty or unrendered page.
  await expect(page.getByRole('heading', { name: benchPress, exact: true })).toBeVisible()
  // The finished view lists only completed sets as text: set 1 (8 reps at +20 kg) is kept, and the unchecked set 2 is not.
  const exerciseSection = page.locator('body')
  await expect(exerciseSection.getByText('8 reps', { exact: true })).toBeVisible()
  await expect(exerciseSection.getByText('6 reps', { exact: true })).toHaveCount(0)
  // Plank had no completed set, so it is removed entirely.
  await expect(page.getByRole('heading', { name: plank, exact: true })).toHaveCount(0)
})

test('Cancel returns to the workout unchanged', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await addSet(page, benchPress, 2)

  await finishButton(page).click()
  const dialog = page.getByRole('dialog', { name: /^Finish with 1 incomplete sets?\?$/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toBeHidden()

  await expect(workoutTitle(page)).toBeVisible()
  await expect(loggedSets(page, benchPress)).toHaveCount(1)
  await expect(completeToggles(page, benchPress)).toHaveCount(2)
  await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('8')

  await goHome(page)
  await expect(page.getByRole('button', { name: 'Resume workout', exact: true })).toBeVisible()
})

test('with no completed sets, Discard workout deletes the workout and returns Home', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)

  await finishButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'No completed sets', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard workout', exact: true }).click()

  await expect(page.getByRole('region', { name: 'Workout summary' })).toBeVisible()
  await expect(workoutTitle(page)).toHaveCount(0)
  await expectNoWorkoutCreated(page)
})

test('finishing never forces values: empty rows open a dialog with no validation alert', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)

  await finishButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'No completed sets', exact: true })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Discard workout', exact: true })).toBeEnabled()
})

test('finishing is blocked while a stopwatch runs, and allowed once it stops', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, plank)
  await page.getByRole('button', { name: 'Start stopwatch for Plank', exact: true }).click()

  await finishButton(page).click()
  await expect(page.getByRole('status').filter({ hasText: 'Stop the running stopwatch before finishing this workout.' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(workoutTitle(page)).toBeVisible()

  await page.getByRole('button', { name: 'Stop stopwatch for Plank', exact: true }).click()
  // The only exercise (Plank) has no completed set, so the "No completed sets" path applies.
  await finishButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'No completed sets', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard workout', exact: true }).click()
  await expectNoWorkoutCreated(page)
})
