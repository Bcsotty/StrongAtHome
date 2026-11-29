import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { chooseCardAction, createFolder, createTemplate, folderToggle, openHome, openPointer, openPreview, plank, templateButton, type DragPointer, type Point } from './uatHelpers'

/*
 * UAT-17: long-press a template card to lift it, drag it onto a folder (or My templates), and drop to move it.
 * Scrolling and tap-to-preview are unchanged, and "Move to folder" stays the accessible alternative.
 *
 * Gesture: press, hold >= 350 ms without moving (the lift), then move in steps and release. Mouse events on the desktop
 * project; CDP touch events on the iPhone project, where page.mouse does not produce touch pointers.
 */

const HOLD_MS = 450

const isIphone = (testInfo: TestInfo) => testInfo.project.name === 'iphone'

/**
 * A drop target, aimed at its folder's header toggle, e.g. "Strength (0)" or "My templates (2)". The header sits at the
 * top of its section and stays on screen, whereas the centre of a long section can fall over another section.
 */
function dropSection(page: Page, toggleName: string): Locator {
  return page.getByRole('button', { name: toggleName, exact: true })
}

/**
 * The centre of a locator in viewport coordinates, so the gesture can start and end on it. The element is scrolled to the
 * middle of the viewport first: a point outside the viewport hit-tests to nothing, the fixed bottom navigation bar covers
 * the bottom band (a press there lands on the nav), and a lifted card auto-scrolls the page when the pointer is within
 * ~80px of the top or bottom edge, so a target aimed at the very top would scroll away from under a stationary pointer.
 */
async function centreOf(locator: Locator): Promise<Point> {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await locator.page().waitForTimeout(50)
  const box = await locator.boundingBox()
  if (!box) throw new Error('Element has no bounding box')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Presses on a card's name, holds long enough to lift it, and returns the pointer still held down. */
async function liftCard(page: Page, testInfo: TestInfo, name: string): Promise<DragPointer> {
  const start = await centreOf(templateButton(page, name))
  const pointer = await openPointer(page, isIphone(testInfo))
  await pointer.down(start)
  await page.waitForTimeout(HOLD_MS)
  await expect(page.locator('html.is-dragging-template')).toBeAttached()
  return pointer
}

/** Drags a held card to the centre of a target and releases. */
async function dropOn(pointer: DragPointer, target: Locator): Promise<void> {
  // The lifted card auto-scrolls the page near the viewport edges, so measure the target once, just before the move.
  const at = await centreOf(target)
  await pointer.moveTo(at, 12)
  // Settle over the target with one more small move: the target highlight is published on pointermove, so a release
  // straight after the last step can read the hover before it reached the header.
  await pointer.moveTo({ x: at.x + 1, y: at.y + 1 }, 2)
  await pointer.up()
  await pointer.close()
}

async function dragCardTo(page: Page, testInfo: TestInfo, cardName: string, target: Locator): Promise<void> {
  const pointer = await liftCard(page, testInfo, cardName)
  await dropOn(pointer, target)
}

test.setTimeout(120_000)

test.describe('UAT-17 drag templates between folders', () => {
  test('dragging a card from My templates onto a folder moves it, and it stays moved after reload', async ({ page }, testInfo) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)

    await dragCardTo(page, testInfo, 'Push day', dropSection(page, 'Strength (0)'))

    await expect(page.getByRole('status').filter({ hasText: 'Moved Push day to Strength' })).toBeVisible()
    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    // My templates is removed once it is empty and no drag is in progress.
    await expect(folderToggle(page, 'My templates (0)')).toHaveCount(0)

    await page.reload()
    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    await expect(page.getByRole('list', { name: 'Strength templates', exact: true }).getByRole('button', { name: 'Push day', exact: true })).toBeVisible()
  })

  test('dropping onto a collapsed folder moves the card into it', async ({ page }, testInfo) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)
    await folderToggle(page, 'Strength (0)').click()
    await expect(folderToggle(page, 'Strength (0)')).toHaveAttribute('aria-expanded', 'false')

    await dragCardTo(page, testInfo, 'Push day', dropSection(page, 'Strength (0)'))

    await expect(page.getByRole('status').filter({ hasText: 'Moved Push day to Strength' })).toBeVisible()
    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
  })

  test('dragging from a folder back to My templates works when My templates was empty', async ({ page }, testInfo) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', folder: 'Strength', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)
    await expect(folderToggle(page, 'My templates (0)')).toHaveCount(0)

    const pointer = await liftCard(page, testInfo, 'Push day')
    await pointer.moveTo(await centreOf(page.getByRole('heading', { name: 'Templates', exact: true })), 4)
    // The My templates zone appears while a card is lifted, even though it has no templates.
    await expect(folderToggle(page, 'My templates (0)')).toBeVisible()
    await dropOn(pointer, dropSection(page, 'My templates (0)'))

    await expect(page.getByRole('status').filter({ hasText: 'Moved Push day to My templates' })).toBeVisible()
    await expect(folderToggle(page, 'Strength (0)')).toBeVisible()
    await expect(folderToggle(page, 'My templates (1)')).toBeVisible()
  })

  test('Escape cancels a drag and leaves the card where it was', async ({ page }, testInfo) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)

    const pointer = await liftCard(page, testInfo, 'Push day')
    await pointer.moveTo(await centreOf(dropSection(page, 'Strength (0)')), 12)
    await page.keyboard.press('Escape')
    await pointer.up()
    await pointer.close()

    await expect(page.locator('html.is-dragging-template')).toHaveCount(0)
    await expect(folderToggle(page, 'Strength (0)')).toBeVisible()
    await expect(folderToggle(page, 'My templates (1)')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Moved Push day' })).toHaveCount(0)
  })

  test('a quick tap still opens the template preview', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)

    const preview = await openPreview(page, 'Push day')
    await expect(preview).toBeVisible()
    await expect(page.locator('html.is-dragging-template')).toHaveCount(0)
  })

  test('scrolling the page with a wheel does not start a drag', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    for (let index = 1; index <= 6; index++) {
      await createTemplate(page, { name: `Routine ${index}`, exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    }
    await openHome(page)
    await page.mouse.move(200, 400)
    await page.mouse.down()
    await page.mouse.move(200, 200, { steps: 10 })
    await page.mouse.up()
    await page.mouse.wheel(0, 400)

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(page.locator('html.is-dragging-template')).toHaveCount(0)
    await expect(page.locator('[data-drag-ghost]')).toHaveCount(0)
  })

  test('a touch drag without a hold scrolls and does not lift a card', async ({ page }, testInfo) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    for (let index = 1; index <= 6; index++) {
      await createTemplate(page, { name: `Routine ${index}`, exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    }
    await openHome(page)
    const start = await centreOf(templateButton(page, 'Routine 1'))

    const pointer = await openPointer(page, isIphone(testInfo))
    await pointer.down(start)
    await pointer.moveTo({ x: start.x, y: start.y - 300 }, 12)
    await pointer.up()
    await pointer.close()

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(page.locator('html.is-dragging-template')).toHaveCount(0)
    await expect(page.locator('[data-drag-ghost]')).toHaveCount(0)
  })

  test('Move to folder in the card menu still moves the template', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await openHome(page)

    await chooseCardAction(page, 'Push day', 'Move to folder')
    await page.getByRole('dialog', { name: 'Move Push day', exact: true }).getByRole('button', { name: 'Strength', exact: true }).click()

    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    await expect(folderToggle(page, 'My templates (0)')).toHaveCount(0)
  })
})
