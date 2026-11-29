import { expect, test } from '@playwright/test'
import { addExercise, benchPress, logRepsSet, startEmptyWorkout } from './helpers'

test('the app shell loads offline and an in-progress workout survives an offline reload', async ({ context, page }) => {
  await page.goto('/')

  // Wait for the service worker, then reload until it controls the page (the first load is uncontrolled).
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await expect.poll(async () => {
    await page.reload()
    return page.evaluate(() => navigator.serviceWorker.controller !== null)
  }, { timeout: 30_000 }).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'A little stronger, every day.' })).toBeVisible()

  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '10' }, 1)

  await page.reload()
  await page.getByRole('button', { name: 'Start or resume workout' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Let’s get to it/ })).toBeVisible()
  await expect(page.getByRole('list', { name: `Sets for ${benchPress}` }).getByRole('listitem')).toHaveCount(1)
})
