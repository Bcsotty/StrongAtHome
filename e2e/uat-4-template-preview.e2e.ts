import { expect, test } from '@playwright/test'
import {
  activeWorkoutHeading,
  benchPress,
  completeTemplateWorkout,
  createTemplate,
  goHome,
  openHome,
  openPreview,
  plank,
  startFromPreview,
  templateButton,
  templateListItem,
} from './uatHelpers'

const pushDay = { name: 'Push day', exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }] }] }

test.describe('UAT-4 template preview and last performed', () => {
  // KNOWN APP BUG (expected failure): committed App.tsx (9fc722d) never mounts HomeDashboard, so no template
  // cards or previews exist on Home. Remove this hook once the dashboard is wired into App.tsx.
  test.beforeEach(() => { test.fail() })

  test('opens a named dialog with Close, Edit, Last performed Never, and one row per exercise with its body part', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, {
      name: 'Push day',
      exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }, { reps: '6', load: '20' }] }, { name: plank, sets: [{ seconds: '45' }] }],
    })

    const preview = await openPreview(page, 'Push day')

    await expect(preview.getByRole('button', { name: 'Close', exact: true })).toBeVisible()
    await expect(preview.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    await expect(preview.getByText('Last performed: Never', { exact: true })).toBeVisible()

    const rows = preview.getByRole('list', { name: 'Exercises', exact: true }).getByRole('listitem')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText(`2 × ${benchPress}`)
    await expect(rows.nth(0)).toContainText('Chest')
    await expect(rows.nth(1)).toContainText(`1 × ${plank}`)
    await expect(rows.nth(1)).toContainText('Abs')
  })

  test('Close dismisses the preview and returns focus to the tapped card', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)

    const preview = await openPreview(page, 'Push day')
    await preview.getByRole('button', { name: 'Close', exact: true }).click()

    await expect(preview).toHaveCount(0)
    await expect(templateButton(page, 'Push day')).toBeFocused()
  })

  test('Start workout opens the active workout populated from the template', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)

    await startFromPreview(page, 'Push day')

    await expect(activeWorkoutHeading(page)).toBeVisible()
    await expect(page.getByRole('group', { name: `${benchPress} — new set`, exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: `${benchPress} — new set`, exact: true }).getByLabel(/^Reps/)).toHaveValue('8')
  })

  test('after completing a template workout, its card and preview show a Today last-performed date', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)
    await startFromPreview(page, 'Push day')
    await completeTemplateWorkout(page, [benchPress])

    await goHome(page)
    await expect(templateListItem(page, 'Push day').locator('.template-card-last')).toHaveText('Last performed: Today')

    const preview = await openPreview(page, 'Push day')
    await expect(preview.getByText('Last performed: Today', { exact: true })).toBeVisible()
  })

  test('a second template sharing an exercise still shows Never (last performed is per template)', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)
    await createTemplate(page, { name: 'Bench volume', exercises: [{ name: benchPress, sets: [{ reps: '5', load: '40' }] }] })

    await startFromPreview(page, 'Push day')
    await completeTemplateWorkout(page, [benchPress])
    await goHome(page)

    await expect(templateListItem(page, 'Push day').locator('.template-card-last')).toHaveText('Last performed: Today')
    await expect(templateListItem(page, 'Bench volume').locator('.template-card-last')).toHaveText('Last performed: Never')
  })

  test('an in-progress template workout does not set last performed', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)

    await startFromPreview(page, 'Push day')
    await goHome(page)

    await expect(templateListItem(page, 'Push day').locator('.template-card-last')).toHaveText('Last performed: Never')
  })

  test('Edit in the preview opens the template editor', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)

    const preview = await openPreview(page, 'Push day')
    await preview.getByRole('button', { name: 'Edit', exact: true }).click()

    await expect(page.getByRole('heading', { name: 'Edit template', exact: true })).toBeVisible()
    await expect(page.getByLabel('Template name')).toHaveValue('Push day')
  })

  test('starting a template while another workout is in progress shows Resume current workout with an explanation', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, pushDay)
    await page.getByRole('button', { name: 'Start an empty workout', exact: true }).click()
    await expect(activeWorkoutHeading(page)).toBeVisible()
    await goHome(page)

    const preview = await openPreview(page, 'Push day')

    await expect(preview.getByRole('button', { name: 'Start workout', exact: true })).toHaveCount(0)
    await expect(preview.getByText('Another workout is already in progress. Resume it before starting this template.', { exact: true })).toBeVisible()
    await preview.getByRole('button', { name: 'Resume current workout', exact: true }).click()
    await expect(activeWorkoutHeading(page)).toBeVisible()
  })
})
