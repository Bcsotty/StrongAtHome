import { expect, type Download, type Locator, type Page, type TestInfo } from '@playwright/test'

/*
 * Shared drivers for the workout screen (compact set UI: exercise cards, set rows, rest rows, header, finish dialogs)
 * plus the Home / picker / history flows. Locators follow the UAT round-2 UI contract (see docs/UAT.md §3).
 * Specs that only need Home or template flows import e2e/uatHelpers.ts instead.
 */

export type NavLabel = 'Home' | 'History' | 'Exercises' | 'Settings'

/** Starter exercise names from src/domain/starterExercises.ts. */
export const benchPress = 'Barbell bench press'
export const plank = 'Plank'

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function navButton(page: Page, label: NavLabel): Locator {
  return page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: label, exact: true })
}

export async function openNav(page: Page, label: NavLabel): Promise<void> {
  await navButton(page, label).click()
}

export async function goHome(page: Page): Promise<void> {
  await openNav(page, 'Home')
  await expect(page.getByRole('region', { name: 'Workout summary' })).toBeVisible()
}

/** The workout screen title (`h1#workout-title`) shows the workout name. */
export function workoutTitle(page: Page): Locator {
  return page.locator('h1#workout-title')
}

/** The sticky header's Finish button. The page also has a finish dialog with the same name, so scope by role and name. */
export function finishButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Finish workout', exact: true })
}

async function expectWorkoutScreen(page: Page): Promise<void> {
  await expect(workoutTitle(page)).toBeVisible()
  await expect(finishButton(page)).toBeVisible()
}

/** Starts an empty workout from the Home dashboard and waits until the workout screen is ready. */
export async function startEmptyWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start an empty workout' }).click()
  await expectWorkoutScreen(page)
}

/** From Home, opens the in-progress workout (the quick-start button becomes "Resume workout"). */
export async function resumeWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Resume workout' }).click()
  await expectWorkoutScreen(page)
}

/**
 * The exercise card for `exerciseName`: the nearest ancestor of its h2 that also contains the card's "Add set to" footer.
 * Element type is not fixed by the UI contract, so the card is found by its contents rather than by tag name.
 */
export function exerciseCard(page: Page, exerciseName: string): Locator {
  const addSet = `Add set to ${exerciseName}`
  return page
    .getByRole('heading', { level: 2, name: exerciseName, exact: true })
    .locator(`xpath=ancestor::*[.//button[@aria-label="${addSet}"]][1]`)
}

/** Adds an exercise to the open workout through the "Add exercises" picker and waits for its card. */
export async function addExercise(page: Page, exerciseName: string): Promise<void> {
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises' })
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(exerciseName)
  await picker.getByRole('checkbox', { name: exerciseName, exact: true }).check()
  await picker.getByRole('button', { name: /^Add \(1\)$/ }).click()
  await expect(exerciseCard(page, exerciseName)).toBeVisible()
}

export function addSetButton(page: Page, exerciseName: string): Locator {
  return page.getByRole('button', { name: `Add set to ${exerciseName}`, exact: true })
}

/** Every set row's ✓ toggle for an exercise (pressed or not), in set order. */
export function completeToggles(page: Page, exerciseName: string): Locator {
  return page.getByRole('button', { name: new RegExp(`^Complete set \\d+ of ${escapeRegExp(exerciseName)}$`) })
}

/** Completed set rows: ✓ toggles with aria-pressed=true. */
export function loggedSets(page: Page, exerciseName: string): Locator {
  return page.getByRole('button', { name: new RegExp(`^Complete set \\d+ of ${escapeRegExp(exerciseName)}$`), pressed: true })
}

export function completeToggle(page: Page, exerciseName: string, set: number): Locator {
  return page.getByRole('button', { name: `Complete set ${set} of ${exerciseName}`, exact: true })
}

/** Reps or Time input for a set row. Values save on blur. */
export function setField(page: Page, exerciseName: string, set: number, field: 'Reps' | 'Time'): Locator {
  return page.getByRole('textbox', { name: `${field} for set ${set} of ${exerciseName}`, exact: true })
}

/** Load input for a set row; the unit is kg or lb. */
export function loadField(page: Page, exerciseName: string, set: number): Locator {
  return page.getByRole('textbox', { name: new RegExp(`^Load \\((kg|lb)\\) for set ${set} of ${escapeRegExp(exerciseName)}$`) })
}

/** The rest row after set `set`. Its accessible name is "Rest after set n of X: m:ss" (plus ", m:ss remaining" while counting down). */
export function restRow(page: Page, exerciseName: string, set: number): Locator {
  return page.getByRole('button', { name: new RegExp(`^Rest after set ${set} of ${escapeRegExp(exerciseName)}(:|$)`) })
}

/** Adds a set row through the card footer and waits until the card has `expectedRows` set rows. */
export async function addSet(page: Page, exerciseName: string, expectedRows: number): Promise<void> {
  await addSetButton(page, exerciseName).click()
  await expect(completeToggles(page, exerciseName)).toHaveCount(expectedRows)
}

/** Returns the first set number whose ✓ is not pressed, adding a row when every existing row is complete. */
async function nextIncompleteSet(page: Page, exerciseName: string): Promise<number> {
  const toggles = completeToggles(page, exerciseName)
  // A newly added exercise seeds its first row asynchronously. Counting before it lands reads zero rows, so the helper would
  // add a second row for a set that already exists. Wait for the seeded row before counting.
  await expect(toggles.first()).toBeVisible()
  const count = await toggles.count()
  for (let index = 0; index < count; index += 1) {
    if ((await toggles.nth(index).getAttribute('aria-pressed')) !== 'true') return index + 1
  }
  await addSet(page, exerciseName, count + 1)
  return count + 1
}

async function completeSet(page: Page, exerciseName: string, set: number): Promise<void> {
  const toggle = completeToggle(page, exerciseName, set)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
}

/** Logs a reps set (with optional load) in the first incomplete row, then waits until `expectedCount` sets are complete. */
export async function logRepsSet(
  page: Page,
  exerciseName: string,
  set: { reps: string; load?: string },
  expectedCount: number,
): Promise<void> {
  const row = await nextIncompleteSet(page, exerciseName)
  await setField(page, exerciseName, row, 'Reps').fill(set.reps)
  if (set.load !== undefined) await loadField(page, exerciseName, row).fill(set.load)
  await completeSet(page, exerciseName, row)
  await expect(loggedSets(page, exerciseName)).toHaveCount(expectedCount)
}

/** Logs a timed set by typing the duration (m:ss or seconds) in the first incomplete row. */
export async function logTimedSet(page: Page, exerciseName: string, seconds: string, expectedCount: number): Promise<void> {
  const row = await nextIncompleteSet(page, exerciseName)
  await setField(page, exerciseName, row, 'Time').fill(seconds)
  await completeSet(page, exerciseName, row)
  await expect(loggedSets(page, exerciseName)).toHaveCount(expectedCount)
}

/**
 * Installs a fake clock at `time` and pauses it 1 s later, so timers (elapsed, rest countdowns) only move when a spec
 * calls page.clock.runFor(). Call before page.goto().
 */
export async function pinClock(page: Page, time: Date): Promise<void> {
  await page.clock.install({ time })
  await page.clock.pauseAt(new Date(time.getTime() + 1_000))
}

/**
 * Installs the clock at `time` but lets it run. Use this when a spec needs a fixed local start time (e.g. the auto-name
 * hour) but not frozen timers: pausing the clock stalls the IndexedDB reads that drive the minimized bar and settings, so
 * the bar never attaches under `pinClock`. The spec then reads state with the real clock running.
 */
export async function setClockStart(page: Page, time: Date): Promise<void> {
  await page.clock.install({ time })
}

/** Opens a "Workout options" menu item (Edit name & notes, Save as template, Cancel workout). */
export async function openWorkoutOptions(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Workout options', exact: true }).click()
  await page.getByRole('menu', { name: 'Workout options', exact: true }).getByRole('menuitem', { name: item, exact: true }).click()
}

/**
 * Opens the finish dialog and confirms it. The confirm button is whichever the dialog offers:
 * "Finish workout" (normal), "Discard and finish" (incomplete sets) or "Discard workout" (no completed sets).
 */
export async function finishWorkout(page: Page): Promise<void> {
  await finishButton(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /^(Finish workout|Discard and finish|Discard workout)$/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()
}

/** Completes a bench press workout: 8 reps at +20 kg, then 6 reps at −10 kg (assistance). */
export async function completeBenchWorkout(page: Page): Promise<void> {
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await logRepsSet(page, benchPress, { reps: '6', load: '-10' }, 2)
  await finishWorkout(page)
}

/** Opens History and the most recent completed workout card (the only one in a fresh context). */
export async function openFirstHistoryWorkout(page: Page): Promise<void> {
  await openNav(page, 'History')
  await page.locator('.history-card').first().click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** Context options from the current project, so a second context emulates the same device. */
export function contextOptionsFor(testInfo: TestInfo) {
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = testInfo.project.use
  return { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }
}

/** Reads a download as text, keeping any BOM (ignoreBOM: true) so callers can check for it. */
export async function readDownloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error(`Download ${download.suggestedFilename()} failed: ${await download.failure()}`)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  let text = ''
  for await (const chunk of stream) text += decoder.decode(chunk, { stream: true })
  return text + decoder.decode()
}
