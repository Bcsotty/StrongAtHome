import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { benchPress, openHome } from './uatHelpers'

const query = 'Barbell bench press'

/** Opens the exercise picker from a new template's editor and returns its dialog. */
async function openEditorPicker(page: Page): Promise<Locator> {
  await openHome(page)
  await page.getByRole('button', { name: '+ Template', exact: true }).click()
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises', exact: true })
  await expect(picker).toBeVisible()
  return picker
}

/** Activates an element the way the project's device does: a tap on iPhone, a click on desktop. */
async function activate(locator: Locator, testInfo: TestInfo): Promise<void> {
  if (testInfo.project.name === 'iphone') await locator.tap()
  else await locator.click()
}

test.describe('UAT-7 picker keeps the search keyboard', () => {
  test('selecting and unselecting a result row keeps focus and the query in the search field', async ({ page }, testInfo) => {
    const picker = await openEditorPicker(page)
    const search = picker.getByRole('searchbox', { name: 'Search exercises', exact: true })
    await search.pressSequentially(query)
    await expect(search).toBeFocused()
    const row = picker.locator('label.picker-row').filter({ hasText: benchPress })
    const checkbox = picker.getByRole('checkbox', { name: benchPress, exact: true })

    await activate(row, testInfo)

    await expect(checkbox).toBeChecked()
    await expect(search).toBeFocused()
    await expect(search).toHaveValue(query)

    await activate(row, testInfo)

    await expect(checkbox).not.toBeChecked()
    await expect(search).toBeFocused()
    await expect(search).toHaveValue(query)
  })

  test('Clear search empties the query and keeps focus in the search field', async ({ page }, testInfo) => {
    const picker = await openEditorPicker(page)
    const search = picker.getByRole('searchbox', { name: 'Search exercises', exact: true })
    await search.pressSequentially('bench')
    const clear = picker.getByRole('button', { name: 'Clear search', exact: true })

    await activate(clear, testInfo)

    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
    await expect(clear).toHaveCount(0)
  })

  test('Tab reaches a result checkbox, and Space toggles it without moving focus', async ({ page }) => {
    const picker = await openEditorPicker(page)
    const search = picker.getByRole('searchbox', { name: 'Search exercises', exact: true })
    await search.pressSequentially(query)
    const checkbox = picker.getByRole('checkbox', { name: benchPress, exact: true })

    // Tab through the picker's controls until the result checkbox has focus.
    for (let presses = 0; presses < 80 && !(await checkbox.evaluate((el) => el === document.activeElement)); presses++) {
      await page.keyboard.press('Tab')
    }
    await expect(checkbox).toBeFocused()

    await page.keyboard.press('Space')
    await expect(checkbox).toBeChecked()
    await expect(checkbox).toBeFocused()
    await expect(search).toHaveValue(query)

    await page.keyboard.press('Space')
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).toBeFocused()
  })
})
