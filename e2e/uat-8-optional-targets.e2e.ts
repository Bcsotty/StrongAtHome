import { expect, test, type Page } from '@playwright/test'
import { addExercisesFromPicker, benchPress, createTemplate, openHome, openPreview, plank } from './uatHelpers'

async function openNewTemplate(page: Page): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: '+ Template', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
}

test.describe('UAT-8 optional template targets', () => {
  test('saves blank reps, duration and load with no error, and counts the blank sets in the preview', async ({ page }) => {
    // createTemplate waits for the saved card on Home, so a rejected save fails here.
    await createTemplate(page, {
      name: 'Open targets',
      exercises: [{ name: benchPress, sets: [{}, {}] }, { name: plank, sets: [{}] }],
    })
    await expect(page.getByRole('alert')).toHaveCount(0)

    const preview = await openPreview(page, 'Open targets')
    const rows = preview.getByRole('list', { name: 'Exercises', exact: true })
    await expect(rows.getByText('2 × Barbell bench press', { exact: true })).toBeVisible()
    await expect(rows.getByText('1 × Plank', { exact: true })).toBeVisible()
  })

  test('a partly filled exercise counts its blank sets in the N × label', async ({ page }) => {
    await createTemplate(page, {
      name: 'Partly set',
      exercises: [{ name: benchPress, sets: [{ reps: '8' }, {}, {}] }],
    })

    const preview = await openPreview(page, 'Partly set')
    await expect(preview.getByRole('list', { name: 'Exercises', exact: true }).getByText('3 × Barbell bench press', { exact: true })).toBeVisible()
  })

  test('an entered reps value of 0 is still rejected and nothing is saved', async ({ page }) => {
    await openNewTemplate(page)
    await page.getByLabel('Template name', { exact: true }).fill('Bad reps')
    await addExercisesFromPicker(page, [benchPress])
    await page.getByRole('group', { name: benchPress, exact: true }).getByLabel('Reps', { exact: true }).fill('0')

    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(page.getByRole('alert').filter({ hasText: `${benchPress}, set 1: enter reps from 1 to 10000.` })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
  })

  test('an entered duration of 0 is still rejected', async ({ page }) => {
    await openNewTemplate(page)
    await page.getByLabel('Template name', { exact: true }).fill('Bad duration')
    await addExercisesFromPicker(page, [plank])
    await page.getByRole('group', { name: plank, exact: true }).getByLabel('Duration (sec)', { exact: true }).fill('0')

    await page.getByRole('button', { name: 'Save template', exact: true }).click()

    await expect(page.getByRole('alert').filter({ hasText: `${plank}, set 1: enter whole seconds from 1 to 86400.` })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
  })
})
