import { expect, test, type Locator, type Page } from '@playwright/test'
import { benchPress, createTemplate, openHome, plank } from './uatHelpers'

/** Minimum visible gap in CSS px between the templates block and the workout summary card (UAT-10). */
const MIN_GAP_PX = 16

async function useTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme', exact: true }).click()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-theme', theme)
}

/** Vertical gap in CSS px between the bottom of `last` and the top of the workout summary card. */
async function gapAboveSummary(page: Page, last: Locator): Promise<number> {
  const summary = await page.locator('section[aria-label="Workout summary"]').boundingBox()
  const bottom = await last.boundingBox()
  if (!summary || !bottom) throw new Error('Templates block or workout summary card is not rendered.')
  return summary.y - (bottom.y + bottom.height)
}

for (const width of [375, 390]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${width}px ${theme}: the empty templates state keeps a gap above the workout summary`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await openHome(page)
      await useTheme(page, theme)
      await expect(page.locator('.templates-section > .template-folder-empty')).toBeVisible()

      expect(await gapAboveSummary(page, page.locator('.templates-section')), 'gap below the templates section (px)').toBeGreaterThanOrEqual(MIN_GAP_PX)
    })

    test(`${width}px ${theme}: the template grid keeps a gap above the workout summary`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await openHome(page)
      await useTheme(page, theme)
      await createTemplate(page, { name: 'Push day', exercises: [{ name: benchPress, sets: [{ reps: '8' }] }] })
      await createTemplate(page, { name: 'Core', exercises: [{ name: plank, sets: [{ seconds: '45' }] }] })
      const lastCard = page.locator('.templates-section li.template-card').last()
      await expect(lastCard).toBeVisible()

      expect(await gapAboveSummary(page, lastCard), 'gap below the last template card (px)').toBeGreaterThanOrEqual(MIN_GAP_PX)
    })
  }
}
