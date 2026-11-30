import { expect, test, type Page } from '@playwright/test'
import { addExercise, benchPress, finishWorkout, goHome, logRepsSet, openFirstHistoryWorkout, pinClock, resumeWorkout, startEmptyWorkout, workoutTitle } from './helpers'

/*
 * UAT-12: the workout shows its elapsed time (m:ss, or h:mm:ss after an hour) measured from the workout start. The time
 * survives navigation and reload, a compact time stays in the sticky toolbar next to Finish, and a finished workout shows
 * its final duration. The clock is pinned so elapsed time only moves when the spec advances it with page.clock.runFor().
 */

// 2026-11-29 09:00:00 local (America/New_York). Pinned so the workout start and the elapsed time are deterministic.
const start = new Date('2026-11-29T09:00:00-05:00')

test.use({ timezoneId: 'America/New_York' })

/** The elapsed line for the active workout, by its accessible text (e.g. "Elapsed time 1:05"). */
function elapsed(page: Page, text: string) {
  return page.getByText(`Elapsed time ${text}`, { exact: true })
}

test('the elapsed time starts at 0:00 and counts in m:ss from the workout start', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)

  await expect(elapsed(page, '0:00')).toBeVisible()
  await page.clock.runFor(65_000)
  await expect(elapsed(page, '1:05')).toBeVisible()
  await page.clock.runFor(4 * 60_000 + 55_000)
  await expect(elapsed(page, '10:00')).toBeVisible()
})

test('the elapsed time switches to h:mm:ss at one hour', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)

  await page.clock.runFor(59 * 60_000 + 59_000)
  await expect(elapsed(page, '59:59')).toBeVisible()
  await page.clock.runFor(1_000)
  await expect(elapsed(page, '1:00:00')).toBeVisible()
  await page.clock.runFor(61 * 60_000 + 5_000)
  await expect(elapsed(page, '2:01:05')).toBeVisible()
})

test('a compact elapsed time stays in the sticky toolbar next to Finish while scrolled', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await page.clock.runFor(125_000)

  // The sticky toolbar is the nearest ancestor of the Finish button that also holds the compact elapsed time.
  const finish = page.getByRole('button', { name: 'Finish workout', exact: true }).first()
  const toolbar = finish.locator('xpath=ancestor::*[.//*[normalize-space(text())="2:05"]][1]')
  await expect(toolbar).toBeVisible()
  await expect(toolbar.getByText('2:05', { exact: true })).toBeVisible()

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(toolbar.getByText('2:05', { exact: true })).toBeInViewport()
  await expect(finish).toBeInViewport()
})

test('the elapsed time survives navigation away and back', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await page.clock.runFor(3 * 60_000 + 20_000)
  await expect(elapsed(page, '3:20')).toBeVisible()

  await goHome(page)
  await page.clock.runFor(40_000)
  await resumeWorkout(page)
  await expect(elapsed(page, '4:00')).toBeVisible()
})

test('the elapsed time survives a reload and keeps counting from the original start', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await page.clock.runFor(90_000)
  await expect(elapsed(page, '1:30')).toBeVisible()

  await page.reload()
  await page.clock.runFor(30_000)
  await expect(workoutTitle(page)).toBeVisible()
  await expect(elapsed(page, '2:00')).toBeVisible()
})

test('a finished workout shows its final duration as "Completed · m:ss"', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await page.clock.runFor(7 * 60_000 + 30_000)
  await finishWorkout(page)

  await openFirstHistoryWorkout(page)
  // Positive control: the finished workout is open before checking its duration.
  await expect(page.getByRole('heading', { name: benchPress, exact: true })).toBeVisible()
  await expect(page.getByText('Completed · 7:30', { exact: true })).toBeVisible()
})

test('a second workout starts its own clock at 0:00', async ({ page }) => {
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await page.clock.runFor(10 * 60_000)
  // A completed set keeps the workout; with no completed set, finishing would discard it (UAT-9).
  await finishWorkout(page)

  await page.clock.runFor(60 * 60_000)
  await page.getByRole('button', { name: 'Start an empty workout', exact: true }).click()
  await expect(workoutTitle(page)).toBeVisible()
  await expect(elapsed(page, '0:00')).toBeVisible()
})
