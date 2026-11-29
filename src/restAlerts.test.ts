import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REST_NOTIFICATIONS_STORAGE_KEY, REST_SOUND_STORAGE_KEY } from './restAlertPreferences'

const rest = { setId: 's1', endsAt: 1_000_000, label: 'Bench press' }

class FakeParam {
  value = 0
  setValueAtTime = vi.fn()
  exponentialRampToValueAtTime = vi.fn()
}
interface FakeOscillator { frequency: FakeParam; type: string; connect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
const contexts: FakeAudioContext[] = []
let nextState: string

class FakeAudioContext {
  state = nextState
  currentTime = 10
  destination = {}
  oscillators: FakeOscillator[] = []
  // Like a real context, resuming completes asynchronously.
  resume = vi.fn(() => Promise.resolve().then(() => { this.state = 'running' }))
  createBuffer = vi.fn(() => ({}))
  createBufferSource = vi.fn(() => ({ buffer: null, connect: vi.fn(), start: vi.fn() }))
  createGain = vi.fn(() => ({ gain: new FakeParam(), connect: vi.fn() }))
  createOscillator = vi.fn(() => {
    const oscillator: FakeOscillator = { frequency: new FakeParam(), type: '', connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
    this.oscillators.push(oscillator)
    return oscillator
  })
  constructor() { contexts.push(this) }
}

let visibility: DocumentVisibilityState = 'visible'

async function load() {
  vi.resetModules()
  return import('./restAlerts')
}

beforeEach(() => {
  contexts.length = 0
  nextState = 'running'
  visibility = 'visible'
  vi.stubGlobal('AudioContext', FakeAudioContext)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'vibrate')
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('playRestChime', () => {
  it('plays a short two-tone chime of about 0.6 seconds', async () => {
    const { unlockRestAudio, playRestChime } = await load()
    unlockRestAudio()
    expect(playRestChime()).toBe(true)
    const [{ oscillators, currentTime }] = contexts
    expect(oscillators.map((oscillator) => oscillator.frequency.value)).toHaveLength(2)
    expect(oscillators[0].frequency.value).not.toBe(oscillators[1].frequency.value)
    const stops = oscillators.map((oscillator) => oscillator.stop.mock.calls[0][0] - currentTime)
    expect(Math.max(...stops)).toBeGreaterThan(0.55)
    expect(Math.max(...stops)).toBeLessThan(0.75)
    oscillators.forEach((oscillator) => expect(oscillator.start).toHaveBeenCalledOnce())
  })

  it('does not schedule sound on a context that is still suspended, so it can never play late', async () => {
    nextState = 'suspended'
    const { unlockRestAudio, playRestChime } = await load()
    unlockRestAudio()
    expect(playRestChime()).toBe(false)
    expect(contexts[0].oscillators).toHaveLength(0)
  })

  it('returns false where Web Audio is unavailable', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const { playRestChime } = await load()
    expect(playRestChime()).toBe(false)
  })
})

describe('previewRestChime', () => {
  it('unlocks, waits for the context to resume, then plays even when the sound setting is off', async () => {
    nextState = 'suspended'
    localStorage.setItem(REST_SOUND_STORAGE_KEY, 'false')
    const { previewRestChime } = await load()
    await expect(previewRestChime()).resolves.toBe(true)
    expect(contexts[0].oscillators).toHaveLength(2)
  })

  it('reports false where Web Audio is unavailable', async () => {
    vi.stubGlobal('AudioContext', undefined)
    await expect((await load()).previewRestChime()).resolves.toBe(false)
  })
})

describe('unlockRestAudio', () => {
  it('creates one context and resumes it when it is not running', async () => {
    nextState = 'suspended'
    const { unlockRestAudio } = await load()
    unlockRestAudio()
    unlockRestAudio()
    expect(contexts).toHaveLength(1)
    expect(contexts[0].resume).toHaveBeenCalled()
  })

  it('unlocks from the first pointerdown or keydown and again when the page becomes visible, until removed', async () => {
    const { installRestAudioUnlock } = await load()
    const remove = installRestAudioUnlock()
    expect(contexts).toHaveLength(0)
    document.dispatchEvent(new Event('pointerdown'))
    expect(contexts).toHaveLength(1)
    contexts[0].state = 'suspended'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(contexts[0].resume).toHaveBeenCalledTimes(1)
    contexts[0].state = 'suspended'
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(contexts[0].resume).toHaveBeenCalledTimes(2)
    remove()
    contexts[0].state = 'suspended'
    document.dispatchEvent(new Event('pointerdown'))
    expect(contexts[0].resume).toHaveBeenCalledTimes(2)
  })

  it('does not create audio on gestures while the sound is switched off', async () => {
    localStorage.setItem(REST_SOUND_STORAGE_KEY, 'false')
    const { installRestAudioUnlock } = await load()
    installRestAudioUnlock()
    document.dispatchEvent(new Event('pointerdown'))
    expect(contexts).toHaveLength(0)
  })
})

describe('alertRestFinished while the page is visible', () => {
  it('plays the chime and vibrates once per rest', async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
    const { unlockRestAudio, alertRestFinished } = await load()
    unlockRestAudio()
    expect(alertRestFinished(rest, rest.endsAt + 300)).toBe('chime')
    expect(alertRestFinished(rest, rest.endsAt + 600)).toBe('none')
    expect(contexts[0].oscillators).toHaveLength(2)
    expect(vibrate).toHaveBeenCalledOnce()
  })

  it('alerts again for the same set only when its deadline was extended and then finishes', async () => {
    const { unlockRestAudio, alertRestFinished } = await load()
    unlockRestAudio()
    expect(alertRestFinished(rest, rest.endsAt)).toBe('chime')
    expect(alertRestFinished({ ...rest, endsAt: rest.endsAt + 15_000 }, rest.endsAt + 15_000)).toBe('chime')
  })

  it('stays silent for a rest that ended long ago, such as after the page was suspended', async () => {
    const { unlockRestAudio, alertRestFinished, STALE_ALERT_MS } = await load()
    unlockRestAudio()
    expect(alertRestFinished(rest, rest.endsAt + STALE_ALERT_MS + 1)).toBe('none')
    expect(contexts[0].oscillators).toHaveLength(0)
  })

  it('stays silent when the sound is switched off', async () => {
    localStorage.setItem(REST_SOUND_STORAGE_KEY, 'false')
    const { unlockRestAudio, alertRestFinished } = await load()
    unlockRestAudio()
    expect(alertRestFinished(rest, rest.endsAt)).toBe('none')
    expect(contexts[0].oscillators).toHaveLength(0)
  })

  it('never shows a notification while the page is visible', async () => {
    const notification = vi.fn()
    vi.stubGlobal('Notification', Object.assign(notification, { permission: 'granted' }))
    localStorage.setItem(REST_NOTIFICATIONS_STORAGE_KEY, 'true')
    const { alertRestFinished } = await load()
    alertRestFinished(rest, rest.endsAt)
    expect(notification).not.toHaveBeenCalled()
  })
})

describe('alertRestFinished while the page is hidden', () => {
  beforeEach(() => {
    visibility = 'hidden'
    localStorage.setItem(REST_NOTIFICATIONS_STORAGE_KEY, 'true')
  })

  it('shows a notification through the service worker with a per-set tag, and no sound', async () => {
    const showNotification = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: vi.fn(() => Promise.resolve({ showNotification })) } })
    const notification = vi.fn()
    vi.stubGlobal('Notification', Object.assign(notification, { permission: 'granted' }))
    const { unlockRestAudio, alertRestFinished } = await load()
    unlockRestAudio()

    expect(alertRestFinished(rest, rest.endsAt + 20_000)).toBe('notification')
    await vi.waitFor(() => expect(showNotification).toHaveBeenCalledOnce())
    expect(showNotification).toHaveBeenCalledWith('Rest finished — Bench press', expect.objectContaining({ body: 'Time for your next set.', tag: 'strong-at-home-rest:s1' }))
    expect(notification).not.toHaveBeenCalled()
    expect(contexts[0].oscillators).toHaveLength(0)
    expect(alertRestFinished(rest, rest.endsAt + 21_000)).toBe('none')
    expect(showNotification).toHaveBeenCalledOnce()
  })

  it('falls back to new Notification when there is no service worker registration', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: vi.fn(() => Promise.resolve(undefined)) } })
    const notification = vi.fn()
    vi.stubGlobal('Notification', Object.assign(notification, { permission: 'granted' }))
    const { alertRestFinished } = await load()
    expect(alertRestFinished(rest, rest.endsAt)).toBe('notification')
    await vi.waitFor(() => expect(notification).toHaveBeenCalledWith('Rest finished — Bench press', expect.objectContaining({ tag: 'strong-at-home-rest:s1' })))
  })

  it('falls back to new Notification when the service worker cannot show it', async () => {
    const showNotification = vi.fn(() => Promise.reject(new Error('no active worker')))
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: () => Promise.resolve({ showNotification }) } })
    const notification = vi.fn()
    vi.stubGlobal('Notification', Object.assign(notification, { permission: 'granted' }))
    const { alertRestFinished } = await load()
    alertRestFinished(rest, rest.endsAt)
    await vi.waitFor(() => expect(notification).toHaveBeenCalledOnce())
  })

  it.each([
    ['permission is not granted', () => vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default' }))],
    ['the Notification API is missing', () => vi.stubGlobal('Notification', undefined)],
    ['the setting is off', () => { vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' })); localStorage.setItem(REST_NOTIFICATIONS_STORAGE_KEY, 'false') }],
  ])('does nothing when %s', async (_name, arrange) => {
    arrange()
    const { alertRestFinished } = await load()
    expect(alertRestFinished(rest, rest.endsAt)).toBe('none')
  })
})

describe('notificationAvailability', () => {
  const setUserAgent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value)

  it('is ready when the Notification API exists', async () => {
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default' }))
    expect((await load()).notificationAvailability()).toBe('ready')
  })

  it('is unsupported when the Notification API is missing', async () => {
    vi.stubGlobal('Notification', undefined)
    expect((await load()).notificationAvailability()).toBe('unsupported')
  })

  it('asks for installation on iPhone Safari outside the Home Screen app', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')
    vi.stubGlobal('Notification', undefined)
    expect((await load()).notificationAvailability()).toBe('needs-install')
  })

  it('is ready for an installed iPhone app', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default' }))
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
    try {
      expect((await load()).notificationAvailability()).toBe('ready')
    } finally {
      Reflect.deleteProperty(navigator, 'standalone')
    }
  })
})
