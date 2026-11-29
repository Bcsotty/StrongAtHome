import { readRestNotificationsEnabled, readRestSoundEnabled } from './restAlertPreferences'

/** A visible rest that ended longer ago than this (e.g. the page was suspended) is announced but never sounded. */
export const STALE_ALERT_MS = 5_000
/** Background timers can be throttled by about a minute; beyond this a notification would be misleading. */
export const STALE_NOTIFICATION_MS = 120_000

const NOTIFICATION_BODY = 'Time for your next set.'
const VIBRATION_PATTERN = [200, 100, 200]
const CHIME_TONES = [{ hz: 880, offset: 0 }, { hz: 1318.51, offset: 0.3 }]
const CHIME_TONE_SECONDS = 0.3

export interface FinishedRest {
  setId: string
  /** The deadline that was reached (epoch ms). A new deadline for the same set (after +15s) alerts again. */
  endsAt: number
  label: string
}

export type RestAlertOutcome = 'chime' | 'notification' | 'none'
export type NotificationAvailability = 'ready' | 'unsupported' | 'needs-install'

type AudioContextConstructor = typeof AudioContext

let audioContext: AudioContext | undefined
const alerted = new Set<string>()

function audioConstructor(): AudioContextConstructor | undefined {
  const scope = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextConstructor }
  return scope.AudioContext ?? scope.webkitAudioContext
}

function resumeIfNeeded(context: AudioContext) {
  // iOS can also report "interrupted", which is not in the DOM typings.
  if ((context.state as string) !== 'running') context.resume().catch(() => undefined)
}

/** Creates or resumes the shared audio context. Call it from a user gesture (iOS refuses otherwise). */
export function unlockRestAudio() {
  try {
    if (audioContext) {
      resumeIfNeeded(audioContext)
      return
    }
    const Context = audioConstructor()
    if (!Context) return
    audioContext = new Context()
    resumeIfNeeded(audioContext)
    // Playing one silent buffer inside the gesture is what fully unlocks output on older iOS versions.
    const silence = audioContext.createBufferSource()
    silence.buffer = audioContext.createBuffer(1, 1, 22_050)
    silence.connect(audioContext.destination)
    silence.start(0)
  } catch {
    // Audio is a best-effort cue.
  }
}

/** Installs the one global unlock listener set. Returns a function that removes it. */
export function installRestAudioUnlock(): () => void {
  const onGesture = () => { if (readRestSoundEnabled()) unlockRestAudio() }
  const onVisibility = () => {
    if (document.visibilityState === 'visible' && audioContext) resumeIfNeeded(audioContext)
  }
  document.addEventListener('pointerdown', onGesture, true)
  document.addEventListener('keydown', onGesture, true)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    document.removeEventListener('pointerdown', onGesture, true)
    document.removeEventListener('keydown', onGesture, true)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

/**
 * Plays the two-tone chime (about 0.6 s). Returns false, and schedules nothing, when audio is unavailable or
 * not yet running, so a sound can never be played late once the context is eventually resumed.
 */
export function playRestChime(): boolean {
  const context = audioContext
  if (!context) return false
  if ((context.state as string) !== 'running') {
    resumeIfNeeded(context)
    return false
  }
  try {
    const start = context.currentTime
    for (const { hz, offset } of CHIME_TONES) {
      const at = start + offset
      const end = at + CHIME_TONE_SECONDS
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = hz
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, end)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(at)
      oscillator.stop(end)
    }
    return true
  } catch {
    return false
  }
}

/** Settings "Test sound": call from a click. Waits for the context to resume, then plays regardless of the setting. */
export async function previewRestChime(): Promise<boolean> {
  unlockRestAudio()
  if (audioContext && (audioContext.state as string) !== 'running') {
    try { await audioContext.resume() } catch { /* handled by the state check in playRestChime */ }
  }
  return playRestChime()
}

function vibrate() {
  try { navigator.vibrate?.(VIBRATION_PATTERN) } catch { /* unsupported or blocked */ }
}

function showBrowserNotification(title: string, options: NotificationOptions) {
  try { new Notification(title, options) } catch { /* e.g. Android Chrome requires a service worker */ }
}

function showNotification(rest: FinishedRest) {
  const title = `Rest finished — ${rest.label}`
  const options: NotificationOptions = {
    body: NOTIFICATION_BODY,
    tag: `strong-at-home-rest:${rest.setId}`,
    icon: `${import.meta.env.BASE_URL}pwa-192x192.png`,
  }
  // getRegistration() resolves even when no worker is registered (dev, tests), unlike serviceWorker.ready.
  const registration = navigator.serviceWorker?.getRegistration?.() ?? Promise.resolve(undefined)
  registration
    .then((active) => {
      if (!active) throw new Error('No service worker registration')
      return active.showNotification(title, options)
    })
    .catch(() => showBrowserNotification(title, options))
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isInstalledApp(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return standalone || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
}

/** Whether notifications can be offered here. iPhone only exposes them to a PWA added to the Home Screen. */
export function notificationAvailability(): NotificationAvailability {
  if (isIos() && !isInstalledApp()) return 'needs-install'
  return typeof Notification === 'undefined' ? 'unsupported' : 'ready'
}

/**
 * Cues a rest that has just reached 0. Runs at most once per set and deadline.
 * Visible page: chime and vibration (never when the rest ended long ago). Hidden page: a notification, when enabled
 * and permitted. The wall-clock `now` lets a late, throttled tick still alert once without replaying stale audio.
 */
export function alertRestFinished(rest: FinishedRest, now: number): RestAlertOutcome {
  const key = `${rest.setId}:${rest.endsAt}`
  if (alerted.has(key)) return 'none'
  if (alerted.size > 200) alerted.clear()
  alerted.add(key)

  const lateness = now - rest.endsAt
  if (document.visibilityState === 'hidden') {
    if (lateness > STALE_NOTIFICATION_MS) return 'none'
    if (!readRestNotificationsEnabled() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return 'none'
    showNotification(rest)
    return 'notification'
  }
  if (lateness > STALE_ALERT_MS || !readRestSoundEnabled()) return 'none'
  const played = playRestChime()
  vibrate()
  return played ? 'chime' : 'none'
}
