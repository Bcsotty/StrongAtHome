import { expect, test } from '@playwright/test'
import { addExercise, benchPress, finishWorkout, goHome, loggedSets, logRepsSet, logTimedSet, openFirstHistoryWorkout, openNav, plank, startEmptyWorkout } from './helpers'

test('logs a workout, resumes it after a reload, and shows it in Home and History', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)

  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await logRepsSet(page, benchPress, { reps: '6', load: '-10' }, 2)

  await addExercise(page, plank)
  await logTimedSet(page, plank, '60', 1)

  // Reload mid-workout: the app returns to Home, and the active session resumes with every set.
  await page.reload()
  await page.getByRole('button', { name: 'Start or resume workout' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Let’s get to it/ })).toBeVisible()
  await expect(loggedSets(page, benchPress)).toHaveCount(2)
  await expect(loggedSets(page, benchPress).nth(0)).toContainText('8')
  await expect(loggedSets(page, benchPress).nth(0)).toContainText('+20 kg')
  await expect(loggedSets(page, benchPress).nth(1)).toContainText('6')
  await expect(loggedSets(page, benchPress).nth(1)).toContainText('−10 kg')
  await expect(loggedSets(page, plank)).toHaveCount(1)
  await expect(loggedSets(page, plank)).toContainText('60')

  await finishWorkout(page)

  await goHome(page)
  const summary = page.getByRole('region', { name: 'Workout summary' })
  await expect(summary.locator('.stat', { hasText: 'workouts' }).locator('strong')).toHaveText('1')

  await openFirstHistoryWorkout(page)
  await expect(page.getByText('−10 kg', { exact: true })).toBeVisible()
  await expect(page.getByText('+20 kg', { exact: true })).toBeVisible()
  await expect(page.getByText('6 reps', { exact: true })).toBeVisible()
})

test('a second workout does not change the first one in history', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '5', load: '10' }, 1)
  await finishWorkout(page)

  await goHome(page)
  await startEmptyWorkout(page)
  await addExercise(page, plank)
  await logTimedSet(page, plank, '30', 1)
  await finishWorkout(page)

  await openNav(page, 'History')
  await expect(page.locator('.history-card')).toHaveCount(2)
})
