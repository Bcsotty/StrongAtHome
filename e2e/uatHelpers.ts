import { expect, type Locator, type Page } from '@playwright/test'

/*
 * Template and dashboard helpers for the UAT specs (UAT-1, UAT-2, UAT-4).
 * Locators use the accessible names in HomeDashboard, TemplateCard, TemplateFolderSection, TemplatePreview,
 * MenuButton, MoveTemplateSheet, ConfirmDialog, TemplateEditor and ExercisePicker.
 * Shared helpers in e2e/helpers.ts are not imported here, so changes to start/add-exercise flows there do not break these specs.
 */

/** Starter exercise names from src/domain/starterExercises.ts. */
export const benchPress = 'Barbell bench press'
export const plank = 'Plank'

export interface TemplateSetSpec {
  reps?: string
  seconds?: string
  /** Signed load in the user's unit, e.g. '-10' for assistance. */
  load?: string
}

export interface TemplateExerciseSpec {
  name: string
  /** One entry per target set. Reps-based exercises need `reps`; time-based exercises need `seconds`. */
  sets: TemplateSetSpec[]
  rest?: string
}

export interface TemplateSpec {
  name: string
  exercises: TemplateExerciseSpec[]
  folder?: string
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function mainNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main navigation' })
}

/** Home's template library: the "Templates" heading only renders on the dashboard. */
function templatesHeading(page: Page): Locator {
  return page.getByRole('heading', { name: 'Templates', exact: true })
}

export async function openHome(page: Page): Promise<void> {
  await page.goto('/')
  await expect(templatesHeading(page)).toBeVisible()
}

export async function goHome(page: Page): Promise<void> {
  await mainNav(page).getByRole('button', { name: 'Home', exact: true }).click()
  await expect(templatesHeading(page)).toBeVisible()
}

export async function openHistory(page: Page): Promise<void> {
  await mainNav(page).getByRole('button', { name: 'History', exact: true }).click()
}

/** Asserts that no workout was created: Home offers a fresh start (no Resume) and History has no completed workouts. */
export async function expectNoWorkoutCreated(page: Page): Promise<void> {
  await goHome(page)
  await expect(page.getByRole('button', { name: 'Start an empty workout', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Resume/ })).toHaveCount(0)
  await openHistory(page)
  await expect(page.getByRole('heading', { name: 'No completed workouts yet' })).toBeVisible()
}

/** A template card's name button. The card name is the button's accessible name. */
export function templateButton(page: Page, name: string): Locator {
  return page.getByRole('button', { name, exact: true })
}

/** The `<li>` card that contains the named template button (summary and last-performed text live inside it). */
export function templateListItem(page: Page, name: string): Locator {
  return page.getByRole('listitem').filter({ has: templateButton(page, name) })
}

/** A folder section's toggle, named "<folder> (<count>)" or "My templates (<count>)". */
export function folderToggle(page: Page, label: string): Locator {
  return page.getByRole('button', { name: label, exact: true })
}

/** Opens a template card's "…" menu and chooses an action (Edit, Duplicate, Move to folder, Delete). */
export async function chooseCardAction(page: Page, templateName: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${templateName}`, exact: true }).click()
  await page.getByRole('menu', { name: `Actions for ${templateName}`, exact: true }).getByRole('menuitem', { name: action, exact: true }).click()
}

/** Opens a folder's "…" menu and chooses an action (Rename, Delete). */
export async function chooseFolderAction(page: Page, folderName: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for folder ${folderName}`, exact: true }).click()
  await page.getByRole('menu', { name: `Actions for folder ${folderName}`, exact: true }).getByRole('menuitem', { name: action, exact: true }).click()
}

/** Answers an in-app prompt dialog (window.prompt is replaced by useConfirm). */
export async function fillInAppPrompt(page: Page, title: string, value: string, confirmLabel: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Folder name', { exact: true }).fill(value)
  await dialog.getByRole('button', { name: confirmLabel, exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** Answers an in-app confirm dialog (window.confirm is replaced by useConfirm). */
export async function confirmInAppDialog(page: Page, title: string, buttonName: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: buttonName, exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** Creates a folder from Home's "New folder" button and waits for its empty section toggle, "<name> (0)". */
export async function createFolder(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  await fillInAppPrompt(page, 'New folder', name, 'Create folder')
  await expect(folderToggle(page, `${name} (0)`)).toBeVisible()
}

/** Opens the picker from the template editor, searches for and selects each exercise, then adds them. */
export async function addExercisesFromPicker(page: Page, names: string[]): Promise<void> {
  await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add exercises', exact: true })
  await expect(picker).toBeVisible()
  const search = picker.getByRole('searchbox', { name: 'Search exercises' })
  for (const name of names) {
    await search.fill(name)
    await picker.getByRole('checkbox', { name, exact: true }).check()
  }
  await picker.getByRole('button', { name: `Add (${names.length})`, exact: true }).click()
  await expect(picker).toBeHidden()
}

/** Fills one exercise group in the template editor: adds the target sets and types reps/seconds/load and rest. */
export async function fillExercise(page: Page, spec: TemplateExerciseSpec): Promise<void> {
  const group = page.getByRole('group', { name: spec.name, exact: true })
  for (let index = 1; index < spec.sets.length; index++) {
    await group.getByRole('button', { name: `Add set to ${spec.name}`, exact: true }).click()
  }
  for (const [index, set] of spec.sets.entries()) {
    const fieldset = group.getByRole('group', { name: `${spec.name} — set ${index + 1}`, exact: true })
    if (set.reps !== undefined) await fieldset.getByLabel('Reps', { exact: true }).fill(set.reps)
    if (set.seconds !== undefined) await fieldset.getByLabel('Duration (sec)', { exact: true }).fill(set.seconds)
    if (set.load !== undefined) await fieldset.getByLabel(/^Load \(/).fill(set.load)
  }
  if (spec.rest !== undefined) await group.getByLabel('Rest after each set (sec)', { exact: true }).fill(spec.rest)
}

/** Creates a template through Home's "+ Template" editor and waits until its card is on the dashboard. */
export async function createTemplate(page: Page, spec: TemplateSpec): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: '+ Template', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New template', exact: true })).toBeVisible()
  await page.getByLabel('Template name').fill(spec.name)
  if (spec.folder !== undefined) await page.getByRole('combobox', { name: /^Folder/ }).selectOption({ label: spec.folder })
  if (spec.exercises.length > 0) await addExercisesFromPicker(page, spec.exercises.map((exercise) => exercise.name))
  for (const exercise of spec.exercises) await fillExercise(page, exercise)
  await page.getByRole('button', { name: 'Save template', exact: true }).click()
  await expect(templatesHeading(page)).toBeVisible()
  await expect(templateButton(page, spec.name)).toBeVisible()
}

/** Opens a template preview by tapping its card, and returns the preview dialog (named by the template). */
export async function openPreview(page: Page, templateName: string): Promise<Locator> {
  await templateButton(page, templateName).click()
  const preview = page.getByRole('dialog', { name: templateName, exact: true })
  await expect(preview).toBeVisible()
  return preview
}

/** Starts a template from its preview and waits for the active workout screen. */
export async function startFromPreview(page: Page, templateName: string): Promise<void> {
  const preview = await openPreview(page, templateName)
  await preview.getByRole('button', { name: 'Start workout', exact: true }).click()
  await expect(activeWorkoutHeading(page)).toBeVisible()
}

/** Vertical scroll position of the page (the scrolling element behind any open dialog). */
export function pageScrollY(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY)
}

export interface Point { x: number; y: number }

/** One primary pointer that can press, hold, move and release, so specs can interleave key presses mid-gesture. */
export interface DragPointer {
  down(at: Point): Promise<void>
  moveTo(to: Point, steps?: number): Promise<void>
  up(): Promise<void>
  close(): Promise<void>
}

/**
 * Mouse events on desktop; CDP touch events on the touch-emulated iPhone project, where page.mouse does not produce
 * touch pointers. Both produce pointer events that the page's pointer handlers receive.
 */
export async function openPointer(page: Page, touch: boolean): Promise<DragPointer> {
  if (!touch) {
    return {
      down: async (at) => { await page.mouse.move(at.x, at.y); await page.mouse.down() },
      moveTo: async (to, steps = 10) => { await page.mouse.move(to.x, to.y, { steps }) },
      up: () => page.mouse.up(),
      close: async () => undefined,
    }
  }
  const client = await page.context().newCDPSession(page)
  let at: Point = { x: 0, y: 0 }
  return {
    down: async (point) => {
      at = point
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    },
    moveTo: async (to, steps = 10) => {
      for (let step = 1; step <= steps; step++) {
        const point = { x: at.x + ((to.x - at.x) * step) / steps, y: at.y + ((to.y - at.y) * step) / steps }
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
      }
      at = to
    },
    up: async () => { await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) },
    close: () => client.detach(),
  }
}

/** The active workout screen's title (`h1#workout-title`). Its text is the workout name, e.g. the template name. */
export function activeWorkoutHeading(page: Page): Locator {
  return page.locator('h1#workout-title')
}

/**
 * Completes each named exercise's prefilled template rows (one ✓ per row), then finishes the workout.
 * Each row's ✓ is "Complete set n of <exercise>"; rows already carry the template targets.
 */
export async function completeTemplateWorkout(page: Page, exerciseNames: string[]): Promise<void> {
  for (const name of exerciseNames) {
    const toggles = page.getByRole('button', { name: new RegExp(`^Complete set \\d+ of ${escapeRegExp(name)}$`) })
    // Wait for the template's rows to render before counting: a count read too early sees no rows and completes nothing.
    await expect(toggles.first()).toBeVisible()
    const count = await toggles.count()
    for (let index = 0; index < count; index += 1) {
      const toggle = toggles.nth(index)
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') {
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      }
    }
  }
  // The header's Finish stays disabled until a set is complete, so wait for it to enable rather than clicking into a disabled control.
  const finish = page.getByRole('button', { name: 'Finish workout', exact: true }).first()
  await expect(finish).toBeEnabled()
  await finish.click()
  const confirm = page.getByRole('dialog', { name: 'Finish this workout?', exact: true })
  await confirm.getByRole('button', { name: 'Finish workout', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Workout finished and saved on this device.' })).toBeVisible()
}
