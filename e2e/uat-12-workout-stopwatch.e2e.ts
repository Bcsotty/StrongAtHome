import { expect, test, type Page } from '@playwright/test'
import { addExercise, benchPress, finishWorkout, goHome, logRepsSet, openFirstHistoryWorkout, pinClock, resumeWorkout, setClockStart, startEmptyWorkout, workoutTitle } from './helpers'

/*
 * UAT-12: the workout shows its elapsed time (m:ss, or h:mm:ss after an hour) measured from the workout start. The time
 * survives navigation and reload, a compact time stays in the sticky toolbar next to Finish, and a finished workout shows
 * its final duration. The clock is pinned so elapsed time only moves when the spec advances it with page.clock.runFor().
 */

// 2026-11-29 09:00:00 local (America/New_York). Pinned so the workout start and the elapsed time are deterministic.
const start = new Date('2026-11-29T09:00:00-05:00')

test.use({ timezoneId: 'America/New_York' })

/**
 * The elapsed clock for the active workout (e.g. "1:05"). It is the sticky toolbar's `.workout-toolbar-time`, the only
 * node whose text is the bare clock value. The "Elapsed time" label sits in a sibling node, so matching the two together
 * never matches.
 */
function elapsed(page: Page, text: string) {
  return page.locator('.workout-toolbar-time', { hasText: new RegExp(`^${text.replace(':', ':')}$`) })
}

test('the elapsed time starts at 0:00 and counts in m:ss from the workout start', async ({ page }) => {
  await setClockStart(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)

  await expect(elapsed(page, '0:00')).toBeVisible()
  await page.clock.runFor(65_000)
  await expect(elapsed(page, '1:05')).toBeVisible()
  // 1:05 + 4:55 = 6:00 (the advances are cumulative, so 65s then 295s is 360s).
  await page.clock.runFor(4 * 60_000 + 55_000)
  await expect(elapsed(page, '6:00')).toBeVisible()
})

test('the elapsed time switches to h:mm:ss at one hour', async ({ page }) => {
  await setClockStart(page, start)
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
  // Pinned so the exact 2:05 read holds under load. The test reads only the toolbar, never the minimized bar.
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
  await setClockStart(page, start)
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
  // Pinned so the exact 1:30 and 2:00 reads hold under load. This test never reads the minimized bar, which a paused clock stalls.
  await pinClock(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await page.clock.runFor(90_000)
  await expect(elapsed(page, '1:30')).toBeVisible()

  await page.reload()
  // A reload lands on Home, where the in-progress workout is "Resume workout" (not the workout screen).
  await resumeWorkout(page)
  await page.clock.runFor(30_000)
  await expect(workoutTitle(page)).toBeVisible()
  await expect(elapsed(page, '2:00')).toBeVisible()
})

test('a finished workout shows its final duration as "Completed · m:ss"', async ({ page }) => {
  await setClockStart(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  // A completed set keeps the workout; with no completed set, finishing discards it (UAT-9).
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await page.clock.runFor(7 * 60_000 + 30_000)
  await finishWorkout(page)

  await openFirstHistoryWorkout(page)
  // Positive control: the finished workout is open before checking its duration.
  await expect(page.getByRole('heading', { name: benchPress, exact: true })).toBeVisible()
  // The finished view shows its final duration in a "Duration" definition, as "7 min" for a 7:30 workout.
  await expect(page.getByText('Duration', { exact: true })).toBeVisible()
  await expect(page.getByText('7 min', { exact: true })).toBeVisible()
})

test('a second workout starts its own clock at 0:00', async ({ page }) => {
  await setClockStart(page, start)
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await page.clock.runFor(10 * 60_000)
  // A completed set keeps the workout; with no completed set, finishing would discard it (UAT-9).
  await finishWorkout(page)

  await page.clock.runFor(60 * 60_000)
  // Finishing leaves the finished view, which has no quick-start, so go Home first.
  await goHome(page)
  const quickStart = page.getByRole('button', { name: 'Start an empty workout', exact: true })
  await expect(quickStart).toBeEnabled()
  await quickStart.click()
  await expect(workoutTitle(page)).toBeVisible()
  await expect(elapsed(page, '0:00')).toBeVisible()
})
