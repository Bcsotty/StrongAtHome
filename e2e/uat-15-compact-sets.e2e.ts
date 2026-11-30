import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { addExercise, addSet, addSetButton, benchPress, completeToggle, completeToggles, exerciseCard, loadField, restRow, setField, startEmptyWorkout } from './helpers'
import { openPointer, type DragPointer, type Point } from './uatHelpers'

/*
 * UAT-15: compact set rows. Each exercise has a column header and one row per set with inline inputs. ✓ marks a set done
 * and starts its rest (unchecking reverts it). A rest row can be tapped to edit it and swiped left to remove it. Sets can be
 * swiped left to delete, and the rest renumbers. The set menu offers the same actions without a gesture. ↑/↓ stay.
 * At 375px there is no horizontal overflow and touch targets are >= 44px in light and dark.
 *
 * Swipes use CDP touch on the touch-emulated iPhone project and mouse drags on desktop (openPointer).
 */

const isIphone = (testInfo: TestInfo) => testInfo.project.name === 'iphone'

/** The swipe-revealed delete control for a set. It is only in the accessibility tree after the row is swiped. */
function swipeDeleteSet(page: Page, exercise: string, set: number): Locator {
  return page.getByRole('button', { name: `Delete set ${set} of ${exercise}`, exact: true })
}

/** The swipe-revealed remove control for a rest row. */
function swipeRemoveRest(page: Page, exercise: string, set: number): Locator {
  return page.getByRole('button', { name: `Remove rest after set ${set} of ${exercise}`, exact: true })
}

/** The set's row menu button ("Set n options for X"). */
function setMenu(page: Page, exercise: string, set: number): Locator {
  return page.getByRole('button', { name: `Set ${set} options for ${exercise}`, exact: true })
}

/** Centre of a locator in viewport coordinates, scrolled into the middle first so the gesture stays on screen. */
async function centreOf(locator: Locator): Promise<Point> {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await locator.page().waitForTimeout(50)
  const box = await locator.boundingBox()
  if (!box) throw new Error('Element has no bounding box')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Swipes a row left from near its right edge, using the project's pointer (touch on iPhone, mouse on desktop). */
async function swipeLeft(page: Page, testInfo: TestInfo, target: Locator, distance = 140): Promise<void> {
  const start = await centreOf(target)
  const pointer: DragPointer = await openPointer(page, isIphone(testInfo))
  await pointer.down({ x: start.x + 60, y: start.y })
  await pointer.moveTo({ x: start.x + 60 - distance, y: start.y }, 12)
  await pointer.up()
  await pointer.close()
}

/** Starts a bench press workout with `sets` rows (each row's ✓ unchecked). */
async function startWithSets(page: Page, sets: number): Promise<void> {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  for (let row = 2; row <= sets; row += 1) await addSet(page, benchPress, row)
}

/** Fills a set's reps and marks it complete, which starts its rest. */
async function completeWithReps(page: Page, set: number, reps: string): Promise<void> {
  await setField(page, benchPress, set, 'Reps').fill(reps)
  await completeToggle(page, benchPress, set).click()
  await expect(completeToggle(page, benchPress, set)).toHaveAttribute('aria-pressed', 'true')
}

test.describe('compact set logging', () => {
  test('each exercise shows its column headers and one compact row per set with inline inputs', async ({ page }) => {
    await startWithSets(page, 2)
    const card = exerciseCard(page, benchPress)

    for (const column of ['Set', 'Previous', '✓']) {
      await expect(card.getByText(column, { exact: true }).first(), `column header "${column}"`).toBeVisible()
    }
    await expect(setField(page, benchPress, 1, 'Reps')).toBeVisible()
    await expect(loadField(page, benchPress, 1)).toBeVisible()
    await expect(completeToggles(page, benchPress)).toHaveCount(2)
  })

  test('✓ marks a set done and starts its rest; unchecking reverts the set to not done', async ({ page }) => {
    await startWithSets(page, 1)
    await completeWithReps(page, 1, '8')
    await expect(restRow(page, benchPress, 1)).toBeVisible()

    // Unchecking reverts the set. The app keeps the rest row (its duration is the rest the set started), so only the
    // toggle's state is asserted.
    await completeToggle(page, benchPress, 1).click()
    await expect(completeToggle(page, benchPress, 1)).toHaveAttribute('aria-pressed', 'false')
    await expect(restRow(page, benchPress, 1)).toBeVisible()
  })

  test('tapping a rest row edits that one rest, and Enter commits it', async ({ page }) => {
    await startWithSets(page, 2)
    await completeWithReps(page, 1, '8')
    await completeWithReps(page, 2, '6')

    await restRow(page, benchPress, 1).click()
    const edit = page.getByRole('textbox', { name: 'Rest after set 1 of Barbell bench press', exact: true })
    await expect(edit).toBeVisible()
    await edit.fill('2:00')
    await edit.press('Enter')

    await expect(restRow(page, benchPress, 1)).toContainText('2:00')
    // Only set 1's rest changed; set 2's rest keeps the exercise default.
    await expect(restRow(page, benchPress, 2)).not.toContainText('2:00')
  })

  test('Escape cancels a rest edit and leaves the rest unchanged', async ({ page }) => {
    await startWithSets(page, 1)
    await completeWithReps(page, 1, '8')

    await restRow(page, benchPress, 1).click()
    const edit = page.getByRole('textbox', { name: 'Rest after set 1 of Barbell bench press', exact: true })
    await edit.fill('5:00')
    await edit.press('Escape')

    // The rest counts down on the running clock, so compare the duration, not the live text: an Escape that committed the
    // edit would make the rest read 5:00, and it must not.
    await expect(edit).toHaveCount(0)
    await expect(restRow(page, benchPress, 1)).not.toContainText('5:00')
    await expect(restRow(page, benchPress, 1)).toContainText(/1:\d{2}/)
  })

  test('the set menu removes a rest with "Remove rest timer"', async ({ page }) => {
    await startWithSets(page, 1)
    await completeWithReps(page, 1, '8')
    await expect(restRow(page, benchPress, 1)).toBeVisible()

    await setMenu(page, benchPress, 1).click()
    await page.getByRole('menuitem', { name: 'Remove rest timer', exact: true }).click()
    await expect(restRow(page, benchPress, 1)).toHaveCount(0)
  })

  test('the set menu adds a rest back with "Add rest timer"', async ({ page }) => {
    await startWithSets(page, 1)
    await completeWithReps(page, 1, '8')
    await setMenu(page, benchPress, 1).click()
    await page.getByRole('menuitem', { name: 'Remove rest timer', exact: true }).click()
    await expect(restRow(page, benchPress, 1)).toHaveCount(0)

    await setMenu(page, benchPress, 1).click()
    await page.getByRole('menuitem', { name: 'Add rest timer', exact: true }).click()
    await expect(restRow(page, benchPress, 1)).toBeVisible()
  })

  test('swiping a rest row left removes it', async ({ page }, testInfo) => {
    await startWithSets(page, 1)
    await completeWithReps(page, 1, '8')
    await expect(restRow(page, benchPress, 1)).toBeVisible()

    // Positive control: the swipe delete control is absent before the swipe.
    await expect(swipeRemoveRest(page, benchPress, 1)).toHaveCount(0)
    await swipeLeft(page, testInfo, restRow(page, benchPress, 1))
    await swipeRemoveRest(page, benchPress, 1).click()
    await expect(restRow(page, benchPress, 1)).toHaveCount(0)
  })

  test('the swipe-revealed delete control is absent until its row is swiped', async ({ page }) => {
    await startWithSets(page, 2)
    await expect(swipeDeleteSet(page, benchPress, 1)).toHaveCount(0)
    await expect(completeToggles(page, benchPress)).toHaveCount(2)
  })

  test('swiping a set left deletes it, and the remaining sets renumber', async ({ page }, testInfo) => {
    await startWithSets(page, 3)
    await setField(page, benchPress, 2, 'Reps').fill('6')
    await setField(page, benchPress, 3, 'Reps').fill('4')

    // Swipe the set's row surface (`.swipe-row`), not the small ✓ button: a gesture that starts on the button doesn't reach
    // the row's swipe handler.
    const setRow = exerciseCard(page, benchPress).locator('.swipe-row').first()
    await swipeLeft(page, testInfo, setRow)
    await swipeDeleteSet(page, benchPress, 1).click()

    await expect(completeToggles(page, benchPress)).toHaveCount(2)
    // The former set 2 (reps 6) is now set 1, and the former set 3 (reps 4) is now set 2.
    await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('6')
    await expect(setField(page, benchPress, 2, 'Reps')).toHaveValue('4')
  })

  test('the set menu deletes a set and renumbers the remaining sets', async ({ page }) => {
    await startWithSets(page, 2)
    await setField(page, benchPress, 2, 'Reps').fill('5')

    await setMenu(page, benchPress, 1).click()
    await page.getByRole('menuitem', { name: 'Delete set', exact: true }).click()

    await expect(completeToggles(page, benchPress)).toHaveCount(1)
    await expect(setField(page, benchPress, 1, 'Reps')).toHaveValue('5')
  })

  test('"+ Add Set (m:ss)" adds a row whose rest uses the exercise default', async ({ page }) => {
    await startWithSets(page, 1)
    await expect(addSetButton(page, benchPress)).toHaveText(/\+ Add Set \(\d+:\d{2}\)/)

    await addSetButton(page, benchPress).click()
    await expect(completeToggles(page, benchPress)).toHaveCount(2)
    await completeToggle(page, benchPress, 2).click()
    await expect(restRow(page, benchPress, 2)).toHaveText(/\d+:\d{2}/)
  })

  test('the set menu toggles the load sign', async ({ page }) => {
    await startWithSets(page, 1)
    await loadField(page, benchPress, 1).fill('20')

    await setMenu(page, benchPress, 1).click()
    await page.getByRole('menuitem', { name: 'Toggle load sign (±)', exact: true }).click()
    await expect(loadField(page, benchPress, 1)).toHaveValue('-20')
  })

  test('the ↑/↓ reorder buttons remain and reorder the exercises', async ({ page }) => {
    await page.goto('/')
    await startEmptyWorkout(page)
    await addExercise(page, benchPress)
    await addExercise(page, 'Plank')

    await page.getByRole('button', { name: 'Move Plank up', exact: true }).click()
    const headings = page.getByRole('heading', { level: 2 })
    await expect(headings.first()).toHaveText('Plank')
    await page.getByRole('button', { name: 'Move Plank down', exact: true }).click()
    await expect(headings.first()).toHaveText(benchPress)
  })
})

test.describe('compact layout at 375px', () => {
  // The iPhone project emulates a mobile device (isMobile); the desktop project does not. Skip the audit off mobile.
  test.skip(({ isMobile }) => !isMobile, 'layout audit runs on the iPhone (375px) project only')

  for (const theme of ['light', 'dark'] as const) {
    test(`no horizontal overflow, and every visible control is at least 44px (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('strong-at-home-theme', value), theme)
      await startWithSets(page, 2)
      await completeWithReps(page, 1, '8')

      const result = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
        const controls = Array.from(document.querySelectorAll<HTMLElement>('button, input, select, textarea')).filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0 && !el.closest('.sr-only') && !(el instanceof HTMLInputElement && el.type === 'hidden')
        })
        const small = controls
          .map((el) => {
            const r = el.getBoundingClientRect()
            const fullWidth = r.width >= window.innerWidth * 0.8
            const ok = fullWidth ? r.height >= 44 : r.width >= 44 && r.height >= 44
            return { name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName, w: Math.round(r.width), h: Math.round(r.height), ok }
          })
          .filter((target) => !target.ok)
          .map(({ name, w, h }) => `${name} ${w}×${h}`)
        return { overflow, controls: controls.length, small }
      })

      expect(result.controls, 'positive control: the audit found controls to check').toBeGreaterThan(0)
      expect(result.overflow, 'horizontal overflow at 375px').toBeLessThanOrEqual(0)
      expect(result.small, 'controls under 44px').toEqual([])
    })
  }
})
