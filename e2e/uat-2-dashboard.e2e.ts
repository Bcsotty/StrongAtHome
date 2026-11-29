import { expect, test } from '@playwright/test'
import {
  benchPress,
  chooseFolderAction,
  confirmInAppDialog,
  createFolder,
  createTemplate,
  fillInAppPrompt,
  folderToggle,
  openHome,
  plank,
  templateButton,
  templateListItem,
} from './uatHelpers'

test.describe('UAT-2 dashboard', () => {
  // KNOWN APP BUG (expected failure): committed App.tsx (9fc722d) never mounts HomeDashboard, so Home has no
  // Templates section. Remove this hook once the dashboard is wired into App.tsx.
  test.beforeEach(() => { test.fail() })

  test('shows the quick start, the Templates heading and its actions', async ({ page }) => {
    await openHome(page)

    await expect(page.getByRole('button', { name: 'Start an empty workout', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New folder', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '+ Template', exact: true })).toBeVisible()
  })

  test('creates a folder through the in-app prompt and shows it with a count of 0', async ({ page }) => {
    await openHome(page)

    await createFolder(page, 'Strength')

    await expect(folderToggle(page, 'Strength (0)')).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByText('No templates in this folder.')).toBeVisible()
  })

  test('shows folder and unfiled counts for templates created in a folder and unfiled', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', folder: 'Strength', exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }] }] })
    await createTemplate(page, { name: 'Core', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    await expect(folderToggle(page, 'Strength (1)')).toBeVisible()
    await expect(folderToggle(page, 'My templates (1)')).toBeVisible()
    await expect(templateButton(page, 'Push day')).toBeVisible()
    await expect(templateButton(page, 'Core')).toBeVisible()
  })

  test('collapses and expands a folder, reflecting aria-expanded', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', folder: 'Strength', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    const toggle = folderToggle(page, 'Strength (1)')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(templateButton(page, 'Push day')).toBeVisible()

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(templateButton(page, 'Push day')).toBeHidden()

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(templateButton(page, 'Push day')).toBeVisible()
  })

  test('renames a folder through its menu', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')

    await chooseFolderAction(page, 'Strength', 'Rename')
    await fillInAppPrompt(page, 'Rename folder', 'Power', 'Rename')

    await expect(folderToggle(page, 'Power (0)')).toBeVisible()
    await expect(folderToggle(page, 'Strength (0)')).toHaveCount(0)
  })

  test('deleting a folder moves its templates into My templates', async ({ page }) => {
    await openHome(page)
    await createFolder(page, 'Strength')
    await createTemplate(page, { name: 'Push day', folder: 'Strength', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    await chooseFolderAction(page, 'Strength', 'Delete')
    await confirmInAppDialog(page, 'Delete the “Strength” folder?', 'Delete folder')

    await expect(folderToggle(page, 'Strength (0)')).toHaveCount(0)
    await expect(folderToggle(page, 'My templates (1)')).toBeVisible()
    await expect(templateButton(page, 'Push day')).toBeVisible()
  })

  test('template cards show the exercise summary and "Never"', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, {
      name: 'Push day',
      exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }] }, { name: plank, sets: [{ seconds: '45' }] }],
    })

    const card = templateListItem(page, 'Push day')
    await expect(card.locator('.template-card-summary')).toHaveText(`${benchPress}, ${plank}`)
    await expect(card.locator('.template-card-last')).toHaveText('Last performed: Never')
  })

  test('on the iPhone project, cards sit two to a row', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', 'The two-column grid is checked on the iPhone project only.')
    // KNOWN APP BUG (expected failure): TemplateFolderSection renders <ul class="template-grid">, but no CSS rule
    // defines .template-grid or .template-card, so cards stack in one column (measured: same-row y offset 145px).
    test.fail()
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
    await createTemplate(page, { name: 'Core', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    const first = await templateListItem(page, 'Push day').boundingBox()
    const second = await templateListItem(page, 'Core').boundingBox()
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    // Two columns: the cards share a row (same top edge) and sit side by side.
    expect(Math.abs(first!.y - second!.y)).toBeLessThan(2)
    expect(first!.x).toBeLessThan(second!.x)
  })

  test('the dashboard has no horizontal overflow', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day with a very long template name for overflow checks', exercises: [{ name: benchPress, sets: [{ reps: '8', load: '20' }] }] })

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('the card "…" menu has aria-haspopup, Escape closes it, and focus returns to the trigger', async ({ page }) => {
    await openHome(page)
    await createTemplate(page, { name: 'Push day', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })

    const trigger = page.getByRole('button', { name: 'Actions for Push day', exact: true })
    await expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    await trigger.click()
    await expect(page.getByRole('menu', { name: 'Actions for Push day', exact: true })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'Actions for Push day', exact: true })).toHaveCount(0)
    await expect(trigger).toBeFocused()
  })
})
