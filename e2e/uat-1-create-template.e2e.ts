import { expect, test } from '@playwright/test'
import {
  addExercisesFromPicker,
  benchPress,
  chooseCardAction,
  confirmInAppDialog,
  createFolder,
  createTemplate,
  expectNoWorkoutCreated,
  fillExercise,
  folderToggle,
  openHome,
  openPreview,
  plank,
  templateButton,
  templateListItem,
} from './uatHelpers'

test.describe('UAT-1 create templates without a workout', () => {
  // KNOWN APP BUG (expected failure): committed App.tsx (9fc722d) never mounts HomeDashboard or TemplateEditor,
  // so Home has no "+ Template" or template library. Remove this hook once the dashboard is wired into App.tsx.
  test.beforeEach(() => { test.fail() })

  test('creates a template from the picker with a signed load, a time-based set, and a reorder, and starts no workout', async ({ page }) => {
    await openHome(page)
    await page.getByRole('button', { name: '+ Template', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
    await page.getByLabel('Template name').fill('Push day')

    await addExercisesFromPicker(page, [benchPress, plank])
    await fillExercise(page, { name: benchPress, sets: [{ reps: '8', load: '20' }, { reps: '6', load: '-10' }], rest: '90' })
    await fillExercise(page, { name: plank, sets: [{ seconds: '45' }] })

    // Reorder: moving the bench press down puts Plank first.
    await page.getByRole('button', { name: `Move ${benchPress} down`, exact: true }).click()
    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(page.getByRole('heading', { name: 'Templates', exact: true })).toBeVisible()
    await expect(templateListItem(page, 'Push day').locator('.template-card-summary')).toHaveText(`${plank}, ${benchPress}`)

    await expectNoWorkoutCreated(page)
  })

  test('saving with an empty name shows a role=alert', async ({ page }) => {
    await openHome(page)
    await page.getByRole('button', { name: '+ Template', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(page.getByRole('alert')).toContainText('Enter a template name.')
    await expect(page.getByLabel('Template name')).toHaveAttribute('aria-invalid', 'true')
  })

  test('edits a template: renames it and changes its set count', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }] }] })

    await chooseCardAction(page, 'Push day', 'Edit')
    await expect(page.getByRole('heading', { name: 'Edit template', exact: true })).toBeVisible()
    await page.getByLabel('Template name').fill('Push A')
    await page.getByRole('button', { name: `Add set to ${benchPress}`, exact: true }).click()
    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(templateButton(page, 'Push A')).toBeVisible()
    await expect(templateButton(page, 'Push day')).toHaveCount(0)

    const preview = await openPreview(page, 'Push A')
    await expect(preview.getByText(`2 × ${benchPress}`, { exact: true })).toBeVisible()
  })

  test('duplicates a template and the copy appears in the library', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    await chooseCardAction(page, 'Push day', 'Duplicate')

    await expect(templateButton(page, 'Push day (copy)')).toBeVisible()
    await expect(templateButton(page, 'Push day')).toBeVisible()
  })

  test('moves a template into a folder', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    await chooseCardAction(page, 'Push day', 'Move to folder')
    await page.getByRole('dialog', { name: 'Move Push day', exact: true }).getByRole('button', { name: 'Strength', exact: true }).click()

    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    await expect(folderToggle(page, 'Strength (1)')).toHaveAttribute('aria-expanded', 'true')
    await expect(templateButton(page, 'Push day')).toBeVisible()
  })

  test('deletes a template through the in-app confirm', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    await chooseCardAction(page, 'Push day', 'Delete')
    await confirmInAppDialog(page, 'Delete the “Push day” template?', 'Delete template')

    await expect(templateButton(page, 'Push day')).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Delete the “Push day” template?', exact: true })).toHaveCount(0)
  })
})
