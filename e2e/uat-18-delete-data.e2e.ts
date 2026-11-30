import { expect, test, type Locator, type Page } from '@playwright/test'
import { benchPress, createFolder, createTemplate, expectNoWorkoutCreated, goHome, openHome, templateButton } from './uatHelpers'

/*
 * UAT-18: Settings > Your data > "Delete all data". Written test-first from the contract. The button is not on master,
 * so these tests are expected to fail there. The visual check is iPhone-only and scoped to the Your data card, using the
 * measurement rules from e2e/uat-visual.e2e.ts (44px targets, WCAG AA text contrast).
 */

const pushDay = 'Push day'
const routineFolder = 'Routines'
const inProgressExercise = 'Push-up'
const welcomeHeading = 'A little stronger, every day.'

function mainNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main navigation' })
}

function yourDataCard(page: Page): Locator {
  return page.getByRole('region', { name: 'Your data', exact: true })
}

function deleteAllButton(page: Page): Locator {
  return yourDataCard(page).getByRole('button', { name: 'Delete all data', exact: true })
}

function deleteAllDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Delete all data?', exact: true })
}

function activeWorkoutTitle(page: Page): Locator {
  return page.locator('h1#workout-title')
}

async function openSettings(page: Page): Promise<void> {
  await mainNav(page).getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Settings/ })).toBeVisible()
}

async function startWorkoutFromHome(page: Page): Promise<void> {
  await goHome(page)
  await page.getByRole('button', { name: 'Start an empty workout', exact: true }).click()
  await expect(activeWorkoutTitle(page)).toBeVisible()
}

/** Adds one exercise to the open workout through its "Add exercises" picker and waits for its set 1 row. */
async function addExercise(page: Page, exercise: string): Promise<void> {
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises', exact: true })
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(exercise)
  await picker.getByRole('checkbox', { name: exercise, exact: true }).check()
  await picker.getByRole('button', { name: 'Add (1)', exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(page.getByRole('button', { name: `Complete set 1 of ${exercise}`, exact: true })).toBeVisible()
}

async function completeFirstSet(page: Page, exercise: string, reps: string): Promise<void> {
  await page.getByRole('textbox', { name: `Reps for set 1 of ${exercise}`, exact: true }).fill(reps)
  const complete = page.getByRole('button', { name: `Complete set 1 of ${exercise}`, exact: true })
  await complete.click()
  await expect(complete).toHaveAttribute('aria-pressed', 'true')
}

async function finishWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Finish this workout?', exact: true })
    .getByRole('button', { name: 'Finish workout', exact: true })
    .click()
  await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()
}

/** Record counts per IndexedDB object store, read through a separate connection (no version change, so no upgrade). */
async function countStores(page: Page, stores: string[]): Promise<Record<string, number>> {
  return page.evaluate(async (names) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('strong-at-home')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      const counts: Record<string, number> = {}
      for (const name of names) {
        counts[name] = db.objectStoreNames.contains(name)
          ? await new Promise<number>((resolve, reject) => {
            const request = db.transaction(name, 'readonly').objectStore(name).count()
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
          : 0
      }
      return counts
    } finally {
      db.close()
    }
  }, stores)
}

/** Seeds a folder, a template, a completed workout, an in-progress workout and (optionally) dark theme. Ends on Settings. */
async function seedData(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await openHome(page)
  await createFolder(page, routineFolder)
  await createTemplate(page, {
    name: pushDay,
    folder: routineFolder,
    exercises: [{ name: benchPress, sets: [{ reps: '8' }] }],
  })

  await startWorkoutFromHome(page)
  await addExercise(page, benchPress)
  await completeFirstSet(page, benchPress, '8')
  await finishWorkout(page)

  await startWorkoutFromHome(page)
  await addExercise(page, inProgressExercise)
  await goHome(page)
  await expect(page.getByRole('button', { name: 'Resume workout', exact: true })).toBeVisible()

  await openSettings(page)
  if (theme === 'dark') await page.getByRole('radio', { name: 'Dark', exact: true }).check()
  await expect(page.locator('main.app-shell')).toHaveAttribute('data-theme', theme)
}

test('Cancel in the confirm dialog changes nothing and returns focus to the button', async ({ page }) => {
  await seedData(page, 'dark')
  const before = await countStores(page, ['workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders'])
  expect(before.workouts, 'seeded workouts (completed + in progress)').toBe(2)
  expect(before.templates, 'seeded templates').toBe(1)

  await deleteAllButton(page).click()
  await expect(deleteAllDialog(page)).toBeVisible()
  await deleteAllDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click()

  await expect(deleteAllDialog(page)).toBeHidden()
  await expect(deleteAllButton(page)).toBeFocused()
  expect(await countStores(page, ['workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders'])).toEqual(before)

  await goHome(page)
  await expect(templateButton(page, pushDay)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume workout', exact: true })).toBeVisible()
})

test('Delete everything clears app data, reloads to first-run state, and keeps offline support', async ({ context, page }) => {
  await seedData(page, 'dark')

  await deleteAllButton(page).click()
  await expect(deleteAllDialog(page)).toBeVisible()
  await deleteAllDialog(page).getByRole('button', { name: 'Delete everything', exact: true }).click()

  // Sync point: the welcome heading only renders on Home, so this waits for the reload to finish.
  await expect(page.getByRole('heading', { level: 1, name: welcomeHeading })).toBeVisible()

  // Home is a first-run state: fresh start, no resume (in-progress workout deleted), no templates or folders, empty History.
  await expectNoWorkoutCreated(page)
  await goHome(page)
  await expect(templateButton(page, pushDay)).toHaveCount(0)
  await expect(page.getByRole('button', { name: new RegExp(`^${routineFolder} \\(`) })).toHaveCount(0)

  expect(await countStores(page, ['workouts', 'workoutExercises', 'sets', 'templates', 'templateFolders'])).toEqual({
    workouts: 0,
    workoutExercises: 0,
    sets: 0,
    templates: 0,
    templateFolders: 0,
  })

  // Theme returns to the default (light), not the dark theme that was seeded.
  await expect(page.locator('main.app-shell')).toHaveAttribute('data-theme', 'light')
  expect(await page.evaluate(() => localStorage.getItem('strong-at-home-theme'))).not.toBe('dark')

  // Starter exercises are seeded again.
  await mainNav(page).getByRole('button', { name: 'Exercises', exact: true }).click()
  await expect(page.getByText(benchPress, { exact: true }).first()).toBeVisible()

  // The service worker is not removed, and the app still loads offline afterwards.
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) !== undefined)).toBe(true)
  await expect.poll(async () => {
    await page.reload()
    return page.evaluate(() => navigator.serviceWorker.controller !== null)
  }, { timeout: 30_000 }).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: welcomeHeading })).toBeVisible()
  await context.setOffline(false)
})

test('the Delete all data button is the last control in the Your data card, below its muted note', async ({ page }) => {
  await seedData(page, 'dark')

  const note = yourDataCard(page).getByText(/^Removes every workout, template, folder, custom exercise and setting from this device/)
  await expect(note).toBeVisible()
  await expect(deleteAllButton(page)).toBeVisible()

  const controls = yourDataCard(page).locator('button, a[href], input, select, textarea')
  await expect(controls.last()).toHaveText('Delete all data')

  const noteBox = await note.boundingBox()
  const buttonBox = await deleteAllButton(page).boundingBox()
  if (!noteBox || !buttonBox) throw new Error('The note or the button has no layout box.')
  expect(noteBox.y + noteBox.height, 'note bottom sits above the button top').toBeLessThanOrEqual(buttonBox.y)
})

interface DeleteAudit {
  buttonFound: boolean
  noteFound: boolean
  width: number
  height: number
  viewportWidth: number
  contrast: Array<{ label: string; ratio: number; required: number }>
}

/** Page-side measurements for the button and its muted note. Same rules as runAuditInPage in e2e/uat-visual.e2e.ts. */
function auditDeleteAllInPage(): DeleteAudit {
  const card = document.querySelector('section[aria-labelledby="settings-data-title"]')
  const button = Array.from(card?.querySelectorAll('button') ?? []).find((el) => el.textContent?.trim() === 'Delete all data')
  const note = Array.from(card?.querySelectorAll('p') ?? []).find((el) => /^Removes every workout/.test(el.textContent?.trim() ?? ''))
  const result: DeleteAudit = {
    buttonFound: button !== undefined,
    noteFound: note !== undefined,
    width: 0,
    height: 0,
    viewportWidth: window.innerWidth,
    contrast: [],
  }
  if (!button || !note) return result

  const box = button.getBoundingClientRect()
  result.width = box.width
  result.height = box.height

  // Accepts rgb()/rgba() and color(srgb r g b / a) (0..1 channels), which Chromium uses for color-mix().
  const parse = (value: string): [number, number, number, number] | null => {
    const srgb = value.match(/^color\(srgb\s+([^)]+)\)$/)
    if (srgb) {
      const parts = srgb[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts.length > 3 ? parts[3] : 1]
    }
    const m = value.match(/^rgba?\(([^)]+)\)$/)
    if (!m) return null
    const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1]
  }
  const lum = (r: number, g: number, b: number) => {
    const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const bgOf = (el: Element): [number, number, number] => {
    let node: Element | null = el
    while (node) {
      const c = parse(getComputedStyle(node).backgroundColor)
      if (c && c[3] > 0.99) return [c[0], c[1], c[2]]
      node = node.parentElement
    }
    return [255, 255, 255]
  }
  const measure = (label: string, el: HTMLElement) => {
    const style = getComputedStyle(el)
    const fg = parse(style.color)
    if (!fg) return
    const bg = bgOf(el)
    const L1 = lum(fg[0], fg[1], fg[2])
    const L2 = lum(bg[0], bg[1], bg[2])
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const size = parseFloat(style.fontSize)
    const bold = parseInt(style.fontWeight, 10) >= 700
    const required = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5
    result.contrast.push({ label, ratio, required })
  }
  measure('"Delete all data" text', button)
  measure('muted note text', note)
  return result
}

for (const theme of ['dark', 'light'] as const) {
  test(`Delete all data has a 44px target and 4.5:1 text contrast in ${theme} theme`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', 'The visual audit runs on the iphone project only.')
    await seedData(page, theme)
    await deleteAllButton(page).scrollIntoViewIfNeeded()

    const audit = await page.evaluate(auditDeleteAllInPage)
    expect(audit.buttonFound, '"Delete all data" button in the Your data card').toBe(true)
    expect(audit.noteFound, 'muted note "Removes every workout…" in the Your data card').toBe(true)

    const fullWidth = audit.width >= audit.viewportWidth * 0.8
    const largeEnough = fullWidth ? audit.height >= 44 : audit.width >= 44 && audit.height >= 44
    expect(largeEnough, `button measures ${Math.round(audit.width)}×${Math.round(audit.height)}px in a ${audit.viewportWidth}px viewport`).toBe(true)

    for (const item of audit.contrast) {
      expect(item.ratio >= item.required, `${item.label}: ${item.ratio.toFixed(2)}:1, need ${item.required}:1`).toBe(true)
    }
  })
}
