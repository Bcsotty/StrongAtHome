import { expect, type Download, type Locator, type Page, type TestInfo } from '@playwright/test'

/*
 * Every interaction with the start-workout and add-exercise screens lives in this file.
 * The Home/start redesign will change these flows; specs should only call the helpers below.
 */

export type NavLabel = 'Home' | 'History' | 'Exercises' | 'Settings'

/** Starter exercise names from src/domain/starterExercises.ts. */
export const benchPress = 'Barbell bench press'
export const plank = 'Plank'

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

/** Starts an empty workout from Home and waits until the workout screen is ready to add exercises. */
export async function startEmptyWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start or resume workout' }).click()
  await page.getByRole('button', { name: 'Start workout', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Let’s get to it/ })).toBeVisible()
}

/** Adds an exercise from the library to the open workout and waits for its new-set entry group. */
export async function addExercise(page: Page, exerciseName: string): Promise<void> {
  const option = page.getByLabel('Choose an exercise').locator('option').filter({ hasText: new RegExp(`^${exerciseName} · `) })
  await page.getByLabel('Choose an exercise').selectOption(await option.getAttribute('value') ?? '')
  await page.getByRole('button', { name: 'Add exercise section' }).click()
  await expect(setEntryGroup(page, exerciseName)).toBeVisible()
}

export function setEntryGroup(page: Page, exerciseName: string): Locator {
  return page.getByRole('group', { name: `${exerciseName} — new set` })
}

export function loggedSets(page: Page, exerciseName: string): Locator {
  return page.getByRole('list', { name: `Sets for ${exerciseName}` }).getByRole('listitem')
}

/** Logs a reps set (with optional load) and waits until the logged-set count reaches `expectedCount`. */
export async function logRepsSet(
  page: Page,
  exerciseName: string,
  set: { reps: string; load?: string },
  expectedCount: number,
): Promise<void> {
  const group = setEntryGroup(page, exerciseName)
  await group.getByLabel(/^Reps/).fill(set.reps)
  if (set.load !== undefined) await group.getByLabel(/^Load/).fill(set.load)
  await group.getByRole('button', { name: /^Add set/ }).click()
  await expect(loggedSets(page, exerciseName)).toHaveCount(expectedCount)
}

/** Logs a timed set by typing the duration and waits until the logged-set count reaches `expectedCount`. */
export async function logTimedSet(page: Page, exerciseName: string, seconds: string, expectedCount: number): Promise<void> {
  const group = setEntryGroup(page, exerciseName)
  await group.getByLabel(/^Duration/).fill(seconds)
  await group.getByRole('button', { name: /^Add set/ }).click()
  await expect(loggedSets(page, exerciseName)).toHaveCount(expectedCount)
}

/** Opens the finish dialog and confirms it. The dialog is scoped because the page has a button with the same name. */
export async function finishWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Finish workout', exact: true }).click()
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
