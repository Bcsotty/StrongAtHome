import { expect, test, type Page } from '@playwright/test'
import { addExercisesFromPicker, benchPress, confirmInAppDialog, fillExercise, fillInAppPrompt, folderToggle, openHome } from './uatHelpers'

/** The editor's Folder select. Its accessible name includes the selected option, so match by prefix (as uatHelpers does). */
const folderSelect = (page: Page) => page.getByRole('combobox', { name: /^Folder/ })
const selectedFolder = (page: Page) => folderSelect(page).locator('option:checked')
const templateName = (page: Page) => page.getByLabel('Template name', { exact: true })
const newFolderButton = (page: Page) => page.getByRole('button', { name: 'New folder', exact: true })

async function openNewTemplate(page: Page): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: '+ Template', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
}

test.describe('UAT-6 create a folder from the template editor', () => {
  test('New folder opens the in-app prompt and selects the created folder', async ({ page }) => {
    await openNewTemplate(page)

    await newFolderButton(page).click()
    await fillInAppPrompt(page, 'New folder', 'Strength', 'Create folder')

    await expect(selectedFolder(page)).toHaveText('Strength')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('keeps the unsaved draft (name and entered values) when a folder is created', async ({ page }) => {
    await openNewTemplate(page)
    await templateName(page).fill('Draft push')
    await addExercisesFromPicker(page, [benchPress])
    const bench = page.getByRole('group', { name: benchPress, exact: true })
    const reps = bench.getByRole('group', { name: `${benchPress} — set 1`, exact: true }).getByLabel('Reps', { exact: true })
    await reps.fill('8')

    await newFolderButton(page).click()
    await fillInAppPrompt(page, 'New folder', 'Strength', 'Create folder')

    await expect(templateName(page)).toHaveValue('Draft push')
    await expect(bench).toBeVisible()
    await expect(reps).toHaveValue('8')
    await expect(selectedFolder(page)).toHaveText('Strength')
  })

  test('Cancel in the prompt creates no folder and leaves the draft unchanged', async ({ page }) => {
    await openNewTemplate(page)
    await templateName(page).fill('Draft push')

    await newFolderButton(page).click()
    await confirmInAppDialog(page, 'New folder', 'Cancel')

    await expect(templateName(page)).toHaveValue('Draft push')
    await expect(folderSelect(page)).toHaveValue('')
    await expect(folderSelect(page).locator('option', { hasText: 'Strength' })).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('rejects a folder name longer than 60 characters inline', async ({ page }) => {
    await openNewTemplate(page)

    await newFolderButton(page).click()
    await fillInAppPrompt(page, 'New folder', 'a'.repeat(61), 'Create folder')

    await expect(page.getByRole('alert').filter({ hasText: 'Folder name must be at most 60 characters.' })).toBeVisible()
    await expect(folderSelect(page)).toHaveValue('')
  })

  test('accepts a folder name of exactly 60 characters', async ({ page }) => {
    const name = 'a'.repeat(60)
    await openNewTemplate(page)

    await newFolderButton(page).click()
    await fillInAppPrompt(page, 'New folder', name, 'Create folder')

    await expect(selectedFolder(page)).toHaveText(name)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('after saving, the template appears inside the new folder on Home', async ({ page }) => {
    await openNewTemplate(page)
    await templateName(page).fill('Draft push')
    await addExercisesFromPicker(page, [benchPress])
    await fillExercise(page, { name: benchPress, sets: [{ reps: '8', load: '20' }] })
    await newFolderButton(page).click()
    await fillInAppPrompt(page, 'New folder', 'Strength', 'Create folder')

    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    await expect(page.getByRole('list', { name: 'Strength templates', exact: true }).getByRole('button', { name: 'Draft push', exact: true })).toBeVisible()
  })
})
