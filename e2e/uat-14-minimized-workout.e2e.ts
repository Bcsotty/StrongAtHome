import { expect, test, type Locator, type Page } from '@playwright/test'
import { addExercise, benchPress, goHome, logRepsSet, openNav, resumeWorkout, setClockStart, startEmptyWorkout, workoutTitle } from './helpers'

/*
 * UAT-14: while a workout is in progress and the user is on another screen, an aside "Active workout timers" above the
 * bottom navigation shows the workout name, the elapsed time and any rest countdown. Tapping it (except Skip and +15s)
 * opens the workout. Skip and +15s work from the bar and stay on the current screen.
 */

const start = new Date('2026-11-29T09:00:00-05:00')

function bar(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Active workout timers', exact: true })
}

/** Starts a workout named by the time of day (09:00 is "Morning workout"), with one completed set so a rest is running. */
async function startWorkoutWithRest(page: Page): Promise<void> {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await expect(page.getByRole('button', { name: /^Rest after set 1 of Barbell bench press/ })).toBeVisible()
}

test.describe('minimized workout bar', () => {
  test.use({ timezoneId: 'America/New_York' })

  test('is shown on Home, History, Exercises and Settings during a workout, and absent on the workout page', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await expect(bar(page)).toHaveCount(0)

    for (const label of ['Home', 'History', 'Exercises', 'Settings'] as const) {
      await openNav(page, label)
      await expect(bar(page), `bar on ${label}`).toBeVisible()
    }

    // "Resume workout" is on Home, so go there first (the loop above leaves the app on Settings).
    await goHome(page)
    await resumeWorkout(page)
    await expect(workoutTitle(page)).toBeVisible()
    await expect(bar(page)).toHaveCount(0)
  })

  test('shows the workout name, the elapsed time and the rest countdown', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await page.clock.runFor(70_000)

    await goHome(page)
    await expect(bar(page).getByText('Morning workout', { exact: true })).toBeVisible()
    // The clock runs in real time between steps, so the elapsed time is at least the 70s advanced, and no more than a few
    // seconds past it. Read it from `.timer-bar-elapsed` and bound it, rather than matching one string.
    const elapsed = bar(page).locator('.timer-bar-elapsed')
    await expect(elapsed).toHaveText(/^1:(1[0-9]|[2-5][0-9])$/)
    // The countdown is the bar's rest value. The default rest is 90s and about 70s have run, so about 20s remain.
    await expect(bar(page).locator('strong:not(.timer-bar-elapsed)', { hasText: /^0:(1[5-9]|2[0-9])$/ })).toBeVisible()
    await expect(bar(page).getByRole('button', { name: 'Skip rest timer', exact: true })).toBeVisible()
    await expect(bar(page).getByRole('button', { name: 'Add 15 seconds to rest timer', exact: true })).toBeVisible()
  })

  test('tapping the bar opens the workout', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await goHome(page)

    await bar(page).getByRole('button', { name: 'Open workout Morning workout', exact: true }).click()
    await expect(workoutTitle(page)).toHaveText('Morning workout')
  })

  test('Skip ends the rest from the bar and stays on the current screen', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await goHome(page)

    await bar(page).getByRole('button', { name: 'Skip rest timer', exact: true }).click()
    await expect(bar(page).getByRole('button', { name: 'Skip rest timer', exact: true })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Workout summary' })).toBeVisible()
    await expect(workoutTitle(page)).toHaveCount(0)
    await expect(bar(page)).toBeVisible()
  })

  test('+15s adds 15 seconds to the rest from the bar and stays on the current screen', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await goHome(page)
    await page.clock.runFor(60_000)

    // 60s of the 90s rest have run, so 30s remain. +15s takes the countdown to 45s.
    await expect(bar(page).getByText(/0:30/)).toBeVisible()
    await bar(page).getByRole('button', { name: 'Add 15 seconds to rest timer', exact: true }).click()
    await expect(bar(page).getByText(/0:45/)).toBeVisible()
    await page.clock.runFor(1_000)
    await expect(bar(page).getByText(/0:44/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Workout summary' })).toBeVisible()
    await expect(workoutTitle(page)).toHaveCount(0)
  })

  test('the bar is hidden once the workout is finished', async ({ page }) => {
    await setClockStart(page, start)
    await startWorkoutWithRest(page)
    await goHome(page)
    await expect(bar(page)).toBeVisible()

    await resumeWorkout(page)
    await page.getByRole('button', { name: 'Finish workout', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^(Finish workout|Discard and finish)$/ }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()
    await goHome(page)
    await expect(bar(page)).toHaveCount(0)
  })
})
