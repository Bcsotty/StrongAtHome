import { expect, test } from '@playwright/test'
import { addExercise, benchPress, finishWorkout, goHome, loadField, loggedSets, logRepsSet, logTimedSet, openFirstHistoryWorkout, openNav, plank, resumeWorkout, setField, startEmptyWorkout } from './helpers'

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
  await resumeWorkout(page)
  await expect(loggedSets(page, benchPress)).toHaveCount(2)
  await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('8')
  await expect(loadField(page, benchPress, 1)).toHaveValue('20')
  await expect(setField(page, benchPress, 2, 'Reps')).toHaveValue('6')
  await expect(loadField(page, benchPress, 2)).toHaveValue('-10')
  await expect(loggedSets(page, plank)).toHaveCount(1)
  // The Time field shows m:ss, so 60 seconds reads "1:00" (the UAT contract's format).
  await expect(setField(page, plank, 1, 'Time')).toHaveValue('1:00')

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
