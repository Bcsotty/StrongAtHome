import { expect, test, type Page } from '@playwright/test'
import { addExercise, benchPress, goHome, logRepsSet, openNav, pinClock, startEmptyWorkout } from './helpers'

/*
 * UAT-13: when a rest countdown reaches 0 while the app is open, a chime plays (Settings toggle, on by default) and the
 * screen-reader status announces it. With notifications enabled and permission granted, a system notification
 * "Rest finished — <exercise>" is shown if the app is hidden but still running. The chime does not play on Skip.
 *
 * Web Audio and the Notification API are stubbed before the app loads. The spec asserts the recorded calls, not internals.
 * iOS delivery to a suspended or closed PWA is out of scope (needs Web Push; see docs/UAT.md §3).
 */

const start = new Date('2026-11-29T09:00:00-05:00')

interface AlertRecord {
  oscillators: number
  notifications: Array<{ title: string; tag?: string }>
  swNotifications: Array<{ title: string; tag?: string }>
}

/** Stubs Web Audio, Notification and the service worker registration, recording each call on `window.__alerts`. */
async function installAlertStubs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record: AlertRecord = { oscillators: 0, notifications: [], swNotifications: [] }
    ;(window as unknown as { __alerts: AlertRecord }).__alerts = record

    class FakeOscillator {
      type = 'sine'
      frequency = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }
      connect() {}
      start() { record.oscillators += 1 }
      stop() {}
    }
    class FakeGain {
      gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
      connect() {}
    }
    class FakeAudioContext {
      state = 'running'
      currentTime = 0
      destination = {}
      resume() { return Promise.resolve() }
      createOscillator() { return new FakeOscillator() }
      createGain() { return new FakeGain() }
    }
    ;(window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext

    class FakeNotification {
      static permission: NotificationPermission = 'granted'
      static requestPermission() { return Promise.resolve<NotificationPermission>('granted') }
      constructor(title: string, options?: { tag?: string }) {
        record.notifications.push({ title, tag: options?.tag })
      }
    }
    ;(window as unknown as { Notification: unknown }).Notification = FakeNotification

    const registration = {
      showNotification(title: string, options?: { tag?: string }) {
        record.swNotifications.push({ title, tag: options?.tag })
        return Promise.resolve()
      },
    }
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: () => Promise.resolve(registration) },
    })
  })
}

async function alerts(page: Page): Promise<AlertRecord> {
  return page.evaluate(() => (window as unknown as { __alerts: AlertRecord }).__alerts)
}

async function notificationCount(page: Page): Promise<number> {
  const recorded = await alerts(page)
  return recorded.swNotifications.length + recorded.notifications.length
}

/** Makes the page look hidden to the app (visibility and the `hidden` flag), then fires visibilitychange. */
async function hideApp(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Starts a workout and completes one set, which starts that set's rest with the exercise's default duration. */
async function startRestingWorkout(page: Page): Promise<void> {
  await page.goto('/')
  await startEmptyWorkout(page)
  await addExercise(page, benchPress)
  await logRepsSet(page, benchPress, { reps: '8', load: '20' }, 1)
  await expect(page.getByRole('button', { name: /^Rest after set 1 of Barbell bench press/ })).toBeVisible()
}

test.describe('rest alerts', () => {
  test.beforeEach(async ({ page }) => {
    await installAlertStubs(page)
    await pinClock(page, start)
  })

  test('the chime plays once when a rest reaches 0 while the app is visible', async ({ page }) => {
    await startRestingWorkout(page)
    // A key press unlocks the audio context (first pointerdown/keydown), without touching any control.
    await page.keyboard.press('Shift')
    const before = (await alerts(page)).oscillators

    await page.clock.runFor(180_000)
    await expect(page.getByRole('status').filter({ hasText: 'Rest finished for Barbell bench press' })).toBeAttached()
    expect((await alerts(page)).oscillators - before, 'the chime plays exactly once at 0').toBe(1)

    // Further time does not replay the chime for the same rest.
    await page.clock.runFor(30_000)
    expect((await alerts(page)).oscillators - before).toBe(1)
  })

  test('Skip ends the rest with no chime and no "Rest finished" announcement', async ({ page }) => {
    await startRestingWorkout(page)
    await page.keyboard.press('Shift')
    const before = (await alerts(page)).oscillators

    // The bar's Skip button shows on every screen except the workout page, so leave the workout first.
    await goHome(page)
    const bar = page.getByRole('complementary', { name: 'Active workout timers' })
    await bar.getByRole('button', { name: 'Skip rest timer', exact: true }).click()
    await page.clock.runFor(5_000)

    expect((await alerts(page)).oscillators).toBe(before)
    await expect(page.getByRole('status').filter({ hasText: 'Rest finished for Barbell bench press' })).toHaveCount(0)
  })

  test('a hidden app with notifications enabled shows one "Rest finished — <exercise>" notification', async ({ page }) => {
    await page.goto('/')
    await openNav(page, 'Settings')
    await page.getByRole('checkbox', { name: 'Rest timer notifications', exact: true }).check()
    await expect(page.getByRole('checkbox', { name: 'Rest timer notifications', exact: true })).toBeChecked()

    await startRestingWorkout(page)
    await hideApp(page)
    await page.clock.runFor(180_000)

    await expect.poll(() => notificationCount(page)).toBe(1)
    const recorded = await alerts(page)
    const shown = [...recorded.swNotifications, ...recorded.notifications]
    expect(shown[0].title).toBe('Rest finished — Barbell bench press')
    expect(shown[0].tag, 'each set gets its own notification tag').toBeTruthy()
  })

  test('notifications are off by default, so a hidden app shows none', async ({ page }) => {
    await startRestingWorkout(page)
    await hideApp(page)
    await page.clock.runFor(180_000)

    // Positive control: the rest actually finished while hidden, so "no notification" is a real result.
    await expect(page.getByRole('status').filter({ hasText: 'Rest finished for Barbell bench press' })).toBeAttached()
    expect(await notificationCount(page)).toBe(0)
  })

  test('the Settings defaults are sound on and notifications off, and both toggles persist', async ({ page }) => {
    await page.goto('/')
    await openNav(page, 'Settings')

    const sound = page.getByRole('checkbox', { name: 'Rest timer sound', exact: true })
    const notifications = page.getByRole('checkbox', { name: 'Rest timer notifications', exact: true })
    await expect(sound).toBeChecked()
    await expect(notifications).not.toBeChecked()
    await expect(page.getByRole('button', { name: 'Test sound', exact: true })).toBeVisible()

    await sound.uncheck()
    await notifications.check()
    await page.reload()
    await openNav(page, 'Settings')
    await expect(page.getByRole('checkbox', { name: 'Rest timer sound', exact: true })).not.toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Rest timer notifications', exact: true })).toBeChecked()

    const stored = await page.evaluate(() => ({
      sound: localStorage.getItem('strong-at-home-rest-sound'),
      notifications: localStorage.getItem('strong-at-home-rest-notifications'),
    }))
    expect(stored).toEqual({ sound: 'false', notifications: 'true' })
  })

  test('with sound turned off in Settings, the chime does not play at 0', async ({ page }) => {
    await page.goto('/')
    await openNav(page, 'Settings')
    await page.getByRole('checkbox', { name: 'Rest timer sound', exact: true }).uncheck()

    await startRestingWorkout(page)
    await page.keyboard.press('Shift')
    const before = (await alerts(page)).oscillators

    await page.clock.runFor(180_000)
    await expect(page.getByRole('status').filter({ hasText: 'Rest finished for Barbell bench press' })).toBeAttached()
    expect((await alerts(page)).oscillators).toBe(before)
  })
})
