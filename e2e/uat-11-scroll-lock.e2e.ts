import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { addExercisesFromPicker, benchPress, chooseCardAction, createFolder, createTemplate, openHome, openPointer, openPreview, pageScrollY, plank } from './uatHelpers'

/*
 * UAT-11: while a dialog is open the page behind it must not scroll (wheel, and touch on iPhone), and the scroll
 * position is restored on close. Scrolling is first proven to work with no dialog open, so the lock assertions
 * cannot pass vacuously on a page that never scrolls.
 */

const isIphone = (testInfo: TestInfo) => testInfo.project.name === 'iphone'

/** Seeds Home with a folder and enough templates that the page is taller than the viewport. */
async function seedTallHome(page: Page): Promise<void> {
  await openHome(page)
  await createFolder(page, 'Strength')
  for (let index = 1; index <= 5; index++) {
    await createTemplate(page, { name: `Routine ${index}`, exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
  }
  await createTemplate(page, { name: 'Leg day', folder: 'Strength', exercises: [{ name: plank, sets: [{ seconds: '60' }] }] })
  await openHome(page)
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  expect(overflow, 'Home must be taller than the viewport for the scroll-lock check to mean anything').toBeGreaterThan(200)
}

async function wheelAt(page: Page, deltaY: number): Promise<void> {
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, deltaY)
}

/** One finger swipe through CDP, which produces real touch pointer events on the touch-emulated iPhone project. */
async function touchSwipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const pointer = await openPointer(page, true)
  await pointer.down(from)
  await pointer.moveTo(to)
  await pointer.up()
  await pointer.close()
}

async function scrollPageTo(page: Page, y: number): Promise<void> {
  await page.evaluate((target) => window.scrollTo(0, target), y)
  await expect.poll(() => pageScrollY(page)).toBe(y)
}

/**
 * The page position the lock holds. While a dialog is open the body is pinned with `position: fixed; top: -<y>px`,
 * which removes the document from flow so `scrollY` reads 0. The pinned offset is the real scroll position.
 */
async function lockedOffset(page: Page): Promise<number> {
  return page.evaluate(() => -parseFloat(document.body.style.top || '0'))
}

/** Waits until the page has stopped moving (touch momentum can keep scrolling for a moment after a swipe). */
async function waitForScrollToSettle(page: Page): Promise<number> {
  let last = -1
  await expect.poll(async () => {
    const now = await pageScrollY(page)
    const settled = now === last
    last = now
    return settled
  }, { timeout: 5000 }).toBe(true)
  return last
}

/**
 * Proves the page scrolls with no dialog open (wheel, and touch on iPhone). Leaves it scrolled part way down, and
 * returns that position, which the dialog must open at and keep.
 */
async function scrollPageBehind(page: Page, testInfo: TestInfo): Promise<number> {
  await scrollPageTo(page, 0)
  await wheelAt(page, 300)
  await expect.poll(() => pageScrollY(page), 'page scrolls by wheel with no dialog open').toBeGreaterThan(0)
  if (isIphone(testInfo)) {
    await scrollPageTo(page, 0)
    await touchSwipe(page, { x: 200, y: 600 }, { x: 200, y: 300 })
    await expect.poll(() => pageScrollY(page), 'page scrolls by touch with no dialog open').toBeGreaterThan(0)
    await waitForScrollToSettle(page)
  }
  await scrollPageTo(page, 400)
  return pageScrollY(page)
}

/**
 * Opens a dialog from a scrolled-down page, asserts the page behind it stays put under wheel and touch, then closes it
 * and asserts the scroll position is restored. `open` is given the baseline so it can check the opener is not moving the page.
 */
async function expectBackgroundLocked(page: Page, testInfo: TestInfo, open: () => Promise<Locator>, close: (dialog: Locator) => Promise<void>): Promise<void> {
  await scrollPageBehind(page, testInfo)
  const dialog = await open()
  await expect(dialog).toBeVisible()
  // The opener (a "…" menu, the editor's Add exercises button) can scroll the element into view before the lock is
  // applied, so the position the lock pins is the one the page was at when the dialog opened. Read that once, then
  // require every later gesture to leave it unchanged.
  await expect.poll(() => lockedOffset(page), 'the lock must pin the page at a real scroll position').toBeGreaterThan(0)
  const before = await lockedOffset(page)

  await wheelAt(page, 500)
  await expect(dialog).toBeVisible()
  await expect.poll(() => lockedOffset(page), 'page position after a wheel gesture while the dialog is open').toBe(before)

  if (isIphone(testInfo)) {
    await touchSwipe(page, { x: 200, y: 650 }, { x: 200, y: 150 })
    await expect(dialog).toBeVisible()
    await expect.poll(() => lockedOffset(page), 'page position after a touch swipe while the dialog is open').toBe(before)
  }

  await close(dialog)
  await expect(dialog).toBeHidden()
  await expect.poll(() => pageScrollY(page), 'scroll position restored on close').toBe(before)
}

test.describe('UAT-11 background locked under dialogs', () => {
  test('the template preview locks the page and restores the scroll position on close', async ({ page }, testInfo) => {
    await seedTallHome(page)

    await expectBackgroundLocked(
      page,
      testInfo,
      () => openPreview(page, 'Routine 2'),
      (preview) => preview.getByRole('button', { name: 'Close', exact: true }).click(),
    )
  })

  test('the Move-to-folder sheet locks the page and restores the scroll position on close', async ({ page }, testInfo) => {
    await seedTallHome(page)

    await expectBackgroundLocked(
      page,
      testInfo,
      async () => {
        await chooseCardAction(page, 'Routine 3', 'Move to folder')
        return page.getByRole('dialog', { name: 'Move Routine 3', exact: true })
      },
      (sheet) => sheet.getByRole('button', { name: 'Close', exact: true }).click(),
    )
  })

  test('a confirm dialog locks the page and restores the scroll position on close', async ({ page }, testInfo) => {
    await seedTallHome(page)

    await expectBackgroundLocked(
      page,
      testInfo,
      async () => {
        await chooseCardAction(page, 'Routine 4', 'Delete')
        return page.getByRole('dialog', { name: 'Delete the “Routine 4” template?', exact: true })
      },
      (confirm) => confirm.getByRole('button', { name: 'Cancel', exact: true }).click(),
    )
  })

  test('the exercise picker in the template editor locks the page and restores the scroll position on close', async ({ page }, testInfo) => {
    await openHome(page)
    await page.getByRole('button', { name: '+ Template', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
    await page.getByLabel('Template name', { exact: true }).fill('Tall editor')
    // Four exercises make the editor taller than the viewport, so the page behind the picker can be scrolled.
    await addExercisesFromPicker(page, [benchPress, plank, 'Push-up', 'Crunch'])
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    expect(overflow, 'the template editor must be taller than the viewport').toBeGreaterThan(200)

    await expectBackgroundLocked(
      page,
      testInfo,
      async () => {
        await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
        return page.getByRole('dialog', { name: 'Add exercises', exact: true })
      },
      (picker) => picker.getByRole('button', { name: 'Close', exact: true }).click(),
    )
  })
})
