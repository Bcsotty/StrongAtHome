import { expect, test, type Page } from '@playwright/test'
import { benchPress, completeBenchWorkout, goHome, openNav, openWorkoutOptions, resumeWorkout, startEmptyWorkout, workoutTitle } from './helpers'

// Pin the browser time zone so the fixed clock values below are unambiguous local times.
test.use({ timezoneId: 'America/New_York' })

const earlyMorning = new Date('2026-11-29T05:30:00-05:00')
const afternoon = new Date('2026-11-29T13:00:00-05:00')

/** Creates a one-exercise template through the Home "+ Template" editor. Saving creates no workout. */
async function createTemplate(page: Page, name: string, exerciseName: string, reps: string): Promise<void> {
  await goHome(page)
  await page.getByRole('button', { name: '+ Template', exact: true }).click()
  await page.getByLabel('Template name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog')
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(exerciseName)
  await picker.getByRole('checkbox', { name: exerciseName, exact: true }).check()
  await picker.getByRole('button', { name: 'Add (1)', exact: true }).click()
  await page.getByRole('group', { name: exerciseName, exact: true }).getByLabel('Reps', { exact: true }).fill(reps)
  await page.getByRole('button', { name: 'Save template', exact: true }).click()
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
}

/** Every window edge in the revised UAT-3 table (local time). Edges are where off-by-one hour bugs show. */
const windowEdges: Array<{ time: string; iso: string; name: string }> = [
  { time: '00:00', iso: '2026-11-29T00:00:00-05:00', name: 'Early morning workout' },
  { time: '05:59', iso: '2026-11-29T05:59:00-05:00', name: 'Early morning workout' },
  { time: '06:00', iso: '2026-11-29T06:00:00-05:00', name: 'Morning workout' },
  { time: '11:59', iso: '2026-11-29T11:59:00-05:00', name: 'Morning workout' },
  { time: '12:00', iso: '2026-11-29T12:00:00-05:00', name: 'Afternoon workout' },
  { time: '16:59', iso: '2026-11-29T16:59:00-05:00', name: 'Afternoon workout' },
  { time: '17:00', iso: '2026-11-29T17:00:00-05:00', name: 'Evening workout' },
  { time: '20:59', iso: '2026-11-29T20:59:00-05:00', name: 'Evening workout' },
  { time: '21:00', iso: '2026-11-29T21:00:00-05:00', name: 'Night workout' },
  { time: '23:59', iso: '2026-11-29T23:59:00-05:00', name: 'Night workout' },
]

test.describe('UAT-3 window edges', () => {
  for (const edge of windowEdges) {
    test(`names a workout started at ${edge.time} "${edge.name}"`, async ({ page }) => {
      await page.clock.install({ time: new Date(edge.iso) })
      await page.goto('/')
      await startEmptyWorkout(page)

      await expect(workoutTitle(page)).toHaveText(edge.name)
    })
  }
})

test.describe('UAT-3 workout auto-naming', () => {
  test('starting an empty workout asks for no name', async ({ page }) => {
    await page.clock.install({ time: earlyMorning })
    await page.goto('/')

    // The name field only exists inside an active workout, never on Home before the start.
    await expect(page.getByRole('button', { name: 'Start an empty workout' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Workout name', exact: true })).toHaveCount(0)

    await startEmptyWorkout(page)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })


  test('the active workout shows "Early morning workout" at 05:30 local time', async ({ page }) => {
    await page.clock.install({ time: earlyMorning })
    await page.goto('/')
    await startEmptyWorkout(page)

    await expect(workoutTitle(page)).toHaveText('Early morning workout')
  })

  test('the active workout shows "Afternoon workout" at 13:00 local time', async ({ page }) => {
    await page.clock.install({ time: afternoon })
    await page.goto('/')
    await startEmptyWorkout(page)

    await expect(workoutTitle(page)).toHaveText('Afternoon workout')
  })

  test('the auto name is editable in workout details and persists after a reload', async ({ page }) => {
    await page.clock.install({ time: earlyMorning })
    await page.goto('/')
    await startEmptyWorkout(page)

    await openWorkoutOptions(page, 'Edit name & notes')
    const sheet = page.getByRole('dialog', { name: 'Workout details' })
    // The field is labelled "Workout name" followed by a visible "Optional" tag, so its accessible name is "Workout name Optional".
    await sheet.getByRole('textbox', { name: /^Workout name\b/ }).fill('Leg day')
    await sheet.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Workout details saved.' })).toBeVisible()

    await page.reload()
    await resumeWorkout(page)
    await expect(workoutTitle(page)).toHaveText('Leg day')
  })

  test('a finished auto-named workout shows its auto name on Home and in History', async ({ page }) => {
    await page.clock.install({ time: earlyMorning })
    await page.goto('/')
    await completeBenchWorkout(page)

    await goHome(page)
    await expect(page.locator('.recent-session-title', { hasText: 'Early morning workout' })).toBeVisible()

    await openNav(page, 'History')
    await expect(page.locator('.history-card-title', { hasText: 'Early morning workout' })).toBeVisible()
  })

  test('a template-started workout uses the template name, not the time-of-day name', async ({ page }) => {
    await page.clock.install({ time: earlyMorning })
    await page.goto('/')
    await createTemplate(page, 'Push day', benchPress, '8')

    await page.getByRole('button', { name: 'Push day', exact: true }).click()
    await page.getByRole('dialog', { name: 'Push day' }).getByRole('button', { name: 'Start workout', exact: true }).click()

    await expect(workoutTitle(page)).toHaveText('Push day')
  })
})
