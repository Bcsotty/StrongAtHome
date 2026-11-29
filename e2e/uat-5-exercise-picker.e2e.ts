import { expect, test, type Locator, type Page } from '@playwright/test'
import { benchPress, plank, setEntryGroup, startEmptyWorkout } from './helpers'

const zercher = 'Zercher carry'

/** Opens the picker from the active workout's "Add exercises" button. */
async function openPicker(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises' })
  await expect(picker).toBeVisible()
  return picker
}

/** Visible exercise names in display order. The picker row name has no ARIA role, so it is read by class. */
async function listedNames(picker: Locator): Promise<string[]> {
  return picker.locator('.picker-row-name').allTextContents()
}

/** Names of the exercise sections in the active workout, in display order (each card has a "Reorder <name>" group). */
async function sectionNames(page: Page): Promise<string[]> {
  const groups = page.getByRole('group', { name: /^Reorder / })
  const count = await groups.count()
  const names: string[] = []
  for (let index = 0; index < count; index += 1) {
    const label = await groups.nth(index).getAttribute('aria-label')
    names.push((label ?? '').replace(/^Reorder /, ''))
  }
  return names
}

test.describe('UAT-5 exercise picker', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await startEmptyWorkout(page)
  })

  test('opens from an active workout and the old exercise dropdown is gone', async ({ page }) => {
    await expect(page.getByRole('combobox', { name: 'Choose an exercise' })).toHaveCount(0)

    const picker = await openPicker(page)
    await expect(picker.getByRole('button', { name: 'Close', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'New', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  })

  test('search narrows the results to matching exercises', async ({ page }) => {
    const picker = await openPicker(page)
    const total = (await listedNames(picker)).length

    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('bench')

    const names = await listedNames(picker)
    expect(names).toContain(benchPress)
    expect(names.length).toBeLessThan(total)
    for (const name of names) expect(name.toLowerCase()).toContain('bench')
  })

  test('the body part filter narrows results, and Equipment narrows them further', async ({ page }) => {
    const picker = await openPicker(page)
    const body = picker.getByRole('combobox', { name: 'Body part' })
    const equipment = picker.getByRole('combobox', { name: 'Equipment' })

    await body.selectOption('Chest')
    const chest = await listedNames(picker)
    expect(chest).toContain(benchPress)
    expect(chest).toContain('Push-up')
    expect(chest.length).toBeGreaterThan(1)

    await equipment.selectOption('Barbell')
    const chestBarbell = await listedNames(picker)
    expect(chestBarbell).toEqual([benchPress])
  })

  test('the sort toggle reverses the order and reports its state with aria-pressed', async ({ page }) => {
    const picker = await openPicker(page)
    const sort = picker.getByRole('button', { name: 'Sort Z to A' })
    await expect(sort).toHaveAttribute('aria-pressed', 'false')
    const ascending = await listedNames(picker)

    await sort.click()

    await expect(picker.getByRole('button', { name: 'Sort A to Z' })).toHaveAttribute('aria-pressed', 'true')
    expect(await listedNames(picker)).toEqual([...ascending].reverse())
  })

  test('letter headings and the jump index are shown', async ({ page }) => {
    const picker = await openPicker(page)

    const index = picker.getByRole('navigation', { name: 'Jump to letter' })
    await expect(index.getByRole('link', { name: 'B', exact: true })).toBeVisible()
    await expect(picker.getByRole('heading', { level: 3, name: 'B', exact: true })).toBeVisible()
  })

  test('multi-select adds exercises in selection order, and reopening shows them as Added', async ({ page }) => {
    const picker = await openPicker(page)

    // Select Plank first, then bench press (across two searches), so selection order differs from alphabetical order.
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(plank)
    await picker.getByRole('checkbox', { name: plank, exact: true }).check()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(benchPress)
    await picker.getByRole('checkbox', { name: benchPress, exact: true }).check()

    await picker.getByRole('button', { name: 'Add (2)', exact: true }).click()

    await expect(picker).toHaveCount(0)
    await expect(setEntryGroup(page, plank)).toBeVisible()
    await expect(setEntryGroup(page, benchPress)).toBeVisible()
    expect(await sectionNames(page)).toEqual([plank, benchPress])

    const reopened = await openPicker(page)
    for (const name of [plank, benchPress]) {
      // Address the row through its checkbox's exact accessible name (hasText would also match "Side plank"),
      // then climb to the wrapping <label class="picker-row"> that holds the "Added" badge.
      const checkbox = reopened.getByRole('checkbox', { name, exact: true })
      await expect(checkbox).toBeDisabled()
      const row = checkbox.locator('xpath=ancestor::label[contains(@class,"picker-row")][1]')
      await expect(row.getByText('Added', { exact: true })).toBeVisible()
    }
  })

  test('an empty search offers to create the exercise, which is then selected and added', async ({ page }) => {
    const picker = await openPicker(page)
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(zercher)

    await picker.getByRole('button', { name: `Create “${zercher}”`, exact: true }).click()

    const form = page.getByRole('dialog', { name: 'New exercise' })
    await expect(form.getByRole('textbox', { name: 'Exercise name' })).toHaveValue(zercher)
    await form.getByRole('button', { name: 'Save exercise', exact: true }).click()

    await expect(picker.getByRole('button', { name: 'Add (1)', exact: true })).toBeVisible()
    await picker.getByRole('button', { name: 'Add (1)', exact: true }).click()

    await expect(setEntryGroup(page, zercher)).toBeVisible()
  })

  test('Escape closes the picker and returns focus to "Add exercises"', async ({ page }) => {
    const picker = await openPicker(page)

    await picker.getByRole('searchbox', { name: 'Search exercises' }).press('Escape')

    await expect(picker).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add exercises', exact: true })).toBeFocused()
  })

  test('on iPhone the picker has no horizontal overflow and its controls are at least 44px tall', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', 'Touch-target and overflow checks run on the iphone project only.')
    const picker = await openPicker(page)

    const overflow = await page.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('.picker-sheet')
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sheet: sheet ? sheet.scrollWidth - sheet.clientWidth : 0,
      }
    })
    expect(overflow.page).toBeLessThanOrEqual(0)
    expect(overflow.sheet).toBeLessThanOrEqual(0)

    // Each row is a <label> wrapping a 24px checkbox, so the row is the tap target.
    const controls = [
      picker.getByRole('button', { name: 'Close', exact: true }),
      picker.getByRole('button', { name: 'New', exact: true }),
      picker.getByRole('button', { name: /^Add/ }),
      picker.getByRole('searchbox', { name: 'Search exercises' }),
      picker.getByRole('combobox', { name: 'Body part' }),
      picker.getByRole('combobox', { name: 'Equipment' }),
      picker.getByRole('button', { name: /^Sort / }),
      picker.getByRole('navigation', { name: 'Jump to letter' }).getByRole('link', { name: 'B', exact: true }),
      picker.locator('label.picker-row').first(),
    ]
    for (const control of controls) {
      const box = await control.boundingBox()
      expect(box, 'control has a layout box').not.toBeNull()
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
  })
})
