import { expect, test, type Locator } from '@playwright/test'
import { benchPress, completeBenchWorkout, contextOptionsFor, openFirstHistoryWorkout, openNav, readDownloadText } from './helpers'

/** The value (<dd>) for a labelled row of the import preview's definition list. */
function previewCount(preview: Locator, label: string): Locator {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return preview.locator('dt').filter({ hasText: new RegExp(`^${escaped}$`) }).locator('xpath=following-sibling::dd')
}

test('exports JSON and CSV backups and restores the JSON into an empty device', async ({ browser, page }, testInfo) => {
  // Force the anchor-download fallback in downloadTextFile instead of the native share sheet.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true })
  })

  await page.goto('/')
  await completeBenchWorkout(page)

  await openNav(page, 'Settings')
  const jsonDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup (JSON)' }).click()
  const json = await jsonDownload
  expect(json.suggestedFilename()).toMatch(/^strong-at-home-backup-\d{4}-\d{2}-\d{2}\.json$/)
  const backupPath = testInfo.outputPath('backup.json')
  await json.saveAs(backupPath)

  const csvDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download workout history (CSV)' }).click()
  const csv = await csvDownload
  expect(csv.suggestedFilename()).toMatch(/^strong-at-home-workouts-\d{4}-\d{2}-\d{2}\.csv$/)
  const csvText = await readDownloadText(csv)
  expect(csvText.charCodeAt(0)).toBe(0xfeff) // UTF-8 BOM, kept by readDownloadText
  const [header, ...rows] = csvText.slice(1).split('\r\n')
  expect(header).toBe('Workout date,Workout name,Started at,Completed at,Exercise,Set,Reps,Duration (sec),Load adjustment (kg),Rest after (sec),Set notes,Workout notes')
  // CSV writes numbers with an ASCII minus (-10), not the U+2212 shown on screen.
  const assistedRow = rows.map((row) => row.split(',')).find((cells) => cells[4] === benchPress && cells[6] === '6')
  expect(assistedRow?.[8]).toBe('-10')

  // A new context has empty IndexedDB, which emulates restoring onto a fresh device.
  const fresh = await browser.newContext(contextOptionsFor(testInfo))
  try {
    const freshPage = await fresh.newPage()
    await freshPage.goto('/')
    await openNav(freshPage, 'Settings')
    await freshPage.getByLabel('Choose backup file').setInputFiles(backupPath)

    const preview = freshPage.getByRole('region', { name: 'Import preview' })
    await expect(preview).toBeVisible()
    await expect(previewCount(preview, 'Workouts')).toHaveText('1')
    await expect(previewCount(preview, 'Completed workouts')).toHaveText('1')
    await expect(previewCount(preview, 'Sets')).toHaveText('2')

    await freshPage.getByRole('button', { name: 'Replace all', exact: true }).click()
    await freshPage.getByRole('dialog').getByRole('button', { name: 'Replace all', exact: true }).click()
    await expect(freshPage.getByRole('status').filter({ hasText: 'Backup imported. Your data was replaced.' })).toBeVisible()

    await openFirstHistoryWorkout(freshPage)
    await expect(freshPage.getByText('−10 kg', { exact: true })).toBeVisible()
    await expect(freshPage.getByText('+20 kg', { exact: true })).toBeVisible()
  } finally {
    await fresh.close()
  }
})
