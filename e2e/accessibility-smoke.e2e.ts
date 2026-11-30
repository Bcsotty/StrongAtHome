import { expect, test } from '@playwright/test'
import { addExercise, benchPress, loggedSets, logRepsSet, navButton, startEmptyWorkout, workoutTitle } from './helpers'

const MIN_TARGET_PX = 44

test('every bottom-nav button is at least 44×44 CSS pixels on iPhone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'Touch target size is checked on the iPhone project only.')
  await page.goto('/')
  for (const label of ['Home', 'History', 'Exercises', 'Settings'] as const) {
    const box = await navButton(page, label).boundingBox()
    expect(box, `${label} has a bounding box`).not.toBeNull()
    expect(box!.width, `${label} width`).toBeGreaterThanOrEqual(MIN_TARGET_PX)
    expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(MIN_TARGET_PX)
  }
})

test('the finish dialog traps focus, and Escape closes it without finishing the workout', async ({ page }) => {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '5' }, 1)

  const finish = page.getByRole('button', { name: 'Finish workout', exact: true })
  await finish.click()

  const dialog = page.getByRole('dialog', { name: 'Finish this workout?' })
  await expect(dialog).toBeVisible()
  // The least destructive control, Cancel, receives initial focus. Focus order inside the dialog is Cancel, then Finish.
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
  const confirm = dialog.getByRole('button', { name: 'Finish workout', exact: true })
  await expect(cancel).toBeFocused()

  await page.keyboard.press('Tab')
  await expect(confirm).toBeFocused()
  // Tab from the last control wraps to the first, so focus never escapes the dialog.
  await page.keyboard.press('Tab')
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(confirm).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  // Escape closes the dialog without finishing: the workout is still open, with its logged set and Finish still enabled.
  await expect(workoutTitle(page)).toBeVisible()
  await expect(loggedSets(page, benchPress)).toHaveCount(1)
  await expect(finish).toBeEnabled()
  await expect(finish).toBeFocused()
})
