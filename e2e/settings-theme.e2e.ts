import { expect, test, type Page } from '@playwright/test'
import { openNav } from './helpers'

const DARK_THEME_COLOR = '#111712'
const LIGHT_THEME_COLOR = '#f6f5f0'

/** Both theme-color metas (one per colour scheme) must carry the chosen theme's colour. */
async function expectThemeColor(page: Page, color: string): Promise<void> {
  const metas = page.locator('meta[name="theme-color"]')
  await expect.poll(() => metas.evaluateAll((elements) => elements.map((element) => (element as HTMLMetaElement).content))).toEqual([color, color])
}

test('dark theme applies to the page and theme-color, and persists across reloads', async ({ page }) => {
  await page.goto('/')
  await openNav(page, 'Settings')
  await page.getByRole('radio', { name: 'Dark' }).check()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectThemeColor(page, DARK_THEME_COLOR)

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectThemeColor(page, DARK_THEME_COLOR)

  await openNav(page, 'Settings')
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked()
})

test('switching back to light restores the light theme-color, and that persists', async ({ page }) => {
  await page.goto('/')
  await openNav(page, 'Settings')
  await page.getByRole('radio', { name: 'Dark' }).check()
  await page.getByRole('radio', { name: 'Light' }).check()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expectThemeColor(page, LIGHT_THEME_COLOR)

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expectThemeColor(page, LIGHT_THEME_COLOR)
})
