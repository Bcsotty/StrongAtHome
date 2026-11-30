import { expect, test, type Locator, type Page } from '@playwright/test'
import { benchPress, goHome, openHistory, openHome } from './uatHelpers'

/*
 * UAT-19: cancel an in-progress workout. Implemented on master; these specs are the acceptance gate.
 * Two entry points: the bottom "Cancel workout" button and the "Workout options" menu item. Both open the
 * "Cancel this workout?" dialog. Confirming deletes the workout and its sets; dismissing keeps them.
 */

const plank = 'Plank'
const crunch = 'Crunch'

function mainNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main navigation' })
}

function activeWorkoutTitle(page: Page): Locator {
  return page.locator('h1#workout-title')
}

function cancelDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Cancel this workout?', exact: true })
}

function bottomCancelButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Cancel workout', exact: true })
}

function timerBar(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Active workout timers', exact: true })
}

/** Each way to open the cancel dialog. The bottom button is rendered on the page; the menu item lives in "Workout options". */
const entryPoints: Array<{ label: string; open: (page: Page) => Promise<void> }> = [
  {
    label: 'bottom button',
    open: (page) => bottomCancelButton(page).click(),
  },
  {
    label: 'options menu',
    open: async (page) => {
      await page.getByRole('button', { name: 'Workout options', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Cancel workout', exact: true }).click()
    },
  },
]

/** Opens the app at Home, starts an empty workout, and waits for the active workout screen. */
async function startWorkoutFromHome(page: Page): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: 'Start an empty workout', exact: true }).click()
  await expect(activeWorkoutTitle(page)).toBeVisible()
}

/** Adds one exercise to the open workout through its "Add exercises" picker and waits for its set 1 row. */
async function addExercise(page: Page, exercise: string): Promise<void> {
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises', exact: true })
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(exercise)
  await picker.getByRole('checkbox', { name: exercise, exact: true }).check()
  await picker.getByRole('button', { name: 'Add (1)', exact: true }).click()
  await expect(picker).toBeHidden()
  // Every measurement mode renders a set-complete button; reps and time inputs differ, so wait on the button.
  await expect(page.getByRole('button', { name: `Complete set 1 of ${exercise}`, exact: true })).toBeVisible()
}

async function completeFirstSet(page: Page, exercise: string, reps: string): Promise<void> {
  await page.getByRole('textbox', { name: `Reps for set 1 of ${exercise}`, exact: true }).fill(reps)
  const complete = page.getByRole('button', { name: `Complete set 1 of ${exercise}`, exact: true })
  await complete.click()
  await expect(complete).toHaveAttribute('aria-pressed', 'true')
}

async function finishWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Finish this workout?', exact: true })
    .getByRole('button', { name: 'Finish workout', exact: true })
    .click()
  await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()
}

/** Finishes one workout so History has a real entry that cancelling must not touch. */
async function completeHistoryWorkout(page: Page): Promise<void> {
  await startWorkoutFromHome(page)
  await addExercise(page, benchPress)
  await completeFirstSet(page, benchPress, '5')
  await finishWorkout(page)
}

/** Starts an in-progress workout with one logged (checked) set, ready to be cancelled. Ends on the workout screen. */
async function startLoggedWorkout(page: Page): Promise<void> {
  await startWorkoutFromHome(page)
  await addExercise(page, benchPress)
  await completeFirstSet(page, benchPress, '8')
}

/** Record counts for the workout-related IndexedDB stores, read through a separate connection (no version change). */
async function countWorkoutRecords(page: Page): Promise<Record<'workouts' | 'workoutExercises' | 'sets', number>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('strong-at-home')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      const count = (name: string) => new Promise<number>((resolve, reject) => {
        const request = db.transaction(name, 'readonly').objectStore(name).count()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      return { workouts: await count('workouts'), workoutExercises: await count('workoutExercises'), sets: await count('sets') }
    } finally {
      db.close()
    }
  })
}

async function expectCancelledToHome(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Start an empty workout', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Resume/ })).toHaveCount(0)
  await expect(timerBar(page)).toHaveCount(0)
}

test('the bottom button or options menu cancels the workout: confirm, Home fresh start, History unchanged, bar gone', async ({ page }) => {
  await completeHistoryWorkout(page)
  await startLoggedWorkout(page)

  // Minimized bar shows on other pages while the workout is in progress.
  await goHome(page)
  await expect(timerBar(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume workout', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Resume workout', exact: true }).click()
  await expect(activeWorkoutTitle(page)).toBeVisible()

  await bottomCancelButton(page).click()
  await expect(cancelDialog(page)).toBeVisible()
  await cancelDialog(page).getByRole('button', { name: 'Cancel workout', exact: true }).click()
  await expect(cancelDialog(page)).toBeHidden()

  await expectCancelledToHome(page)

  // History keeps only the workout that was finished before the cancelled one.
  await openHistory(page)
  await expect(page.locator('.history-card')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'No completed workouts yet' })).toHaveCount(0)
  await expect(timerBar(page)).toHaveCount(0)
})

for (const entry of entryPoints) {
  test(`cancel from the ${entry.label} deletes the workout and its sets, then returns Home`, async ({ page }) => {
    await startLoggedWorkout(page)
    await entry.open(page)

    await expect(cancelDialog(page)).toBeVisible()
    await cancelDialog(page).getByRole('button', { name: 'Cancel workout', exact: true }).click()
    await expect(cancelDialog(page)).toBeHidden()

    await expectCancelledToHome(page)

    // The workout, its exercise entries and its logged sets are all deleted from IndexedDB, not just hidden.
    expect(await countWorkoutRecords(page)).toEqual({ workouts: 0, workoutExercises: 0, sets: 0 })
  })

  test(`dismissing the dialog from the ${entry.label} leaves the workout and its logged sets unchanged`, async ({ page }) => {
    await startLoggedWorkout(page)
    await entry.open(page)

    await expect(cancelDialog(page)).toBeVisible()
    await cancelDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(cancelDialog(page)).toBeHidden()

    await expect(activeWorkoutTitle(page)).toBeVisible()
    await expect(page.getByRole('button', { name: `Complete set 1 of ${benchPress}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('textbox', { name: `Reps for set 1 of ${benchPress}`, exact: true })).toHaveValue('8')

    // Still in progress: Home offers Resume.
    await goHome(page)
    await expect(page.getByRole('button', { name: 'Resume workout', exact: true })).toBeVisible()
  })
}

test('the bottom Cancel workout button is reachable by scrolling and sits above the bottom nav on iPhone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'The bottom-button reachability check runs on the iphone project only.')
  await startWorkoutFromHome(page)
  await addExercise(page, benchPress)
  await addExercise(page, plank)
  await addExercise(page, crunch)

  // The page must be taller than the viewport, so the bottom button starts below the fold.
  const scrollable = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  expect(scrollable, 'the workout page is taller than the viewport').toBeGreaterThan(0)

  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))

  const button = bottomCancelButton(page)
  await expect(button).toBeVisible()
  const box = await button.boundingBox()
  const nav = await mainNav(page).boundingBox()
  const viewport = page.viewportSize()
  if (!box || !nav || !viewport) throw new Error('The button, the bottom nav or the viewport has no layout box.')

  expect(box.y, 'button top is inside the viewport').toBeGreaterThanOrEqual(0)
  expect(box.y + box.height, 'button bottom is inside the viewport').toBeLessThanOrEqual(viewport.height)
  expect(box.y + box.height, 'button bottom sits above the bottom nav').toBeLessThanOrEqual(nav.y)

  // Nothing else is painted over the button's centre (the bottom nav or a timer bar would take the tap).
  const hitIsButton = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button.workout-cancel-button') !== null, {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  })
  expect(hitIsButton, 'the element at the button centre is the Cancel workout button').toBe(true)
})
