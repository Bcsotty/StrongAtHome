import { useState } from 'react'
import './restAlertSettings.css'
import {
  readRestNotificationsEnabled, readRestSoundEnabled, writeRestNotificationsEnabled, writeRestSoundEnabled,
} from './restAlertPreferences'
import { notificationAvailability, previewRestChime } from './restAlerts'

const BLOCKED_MESSAGE = 'Notifications are blocked for this app. Allow them in your device or browser settings, then try again.'
const NO_SOUND_MESSAGE = 'The test sound could not play. Check that your device is not on silent and the volume is up.'

function granted(): boolean {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted'
}

/** Device-only rest timer alert preferences (not part of backups). Rendered inside the Settings "Preferences" card. */
export function RestAlertSettings() {
  const availability = notificationAvailability()
  const [sound, setSound] = useState(readRestSoundEnabled)
  // A saved "on" only counts while the browser still grants permission.
  const [notifications, setNotifications] = useState(() => availability === 'ready' && readRestNotificationsEnabled() && granted())
  const [message, setMessage] = useState('')

  function changeSound(enabled: boolean) {
    setSound(enabled)
    writeRestSoundEnabled(enabled)
    setMessage('')
  }

  async function testSound() {
    setMessage('')
    if (!await previewRestChime()) setMessage(NO_SOUND_MESSAGE)
  }

  async function changeNotifications(enabled: boolean) {
    setMessage('')
    if (!enabled) {
      setNotifications(false)
      writeRestNotificationsEnabled(false)
      return
    }
    // Permission must be requested from the click itself, which this is.
    let permission: NotificationPermission = Notification.permission
    if (permission === 'default') {
      try { permission = await Notification.requestPermission() } catch { permission = 'denied' }
    }
    const allowed = permission === 'granted'
    setNotifications(allowed)
    writeRestNotificationsEnabled(allowed)
    if (!allowed) setMessage(BLOCKED_MESSAGE)
  }

  const unavailable = availability !== 'ready'
  return (
    <div className="rest-alert-settings">
      <h3 className="settings-subheading">Rest timer alerts</h3>

      <label className="settings-choice rest-alert-toggle">
        <input type="checkbox" checked={sound} onChange={(event) => changeSound(event.target.checked)} />
        <span>Rest timer sound</span>
      </label>
      <p className="settings-help">Plays a short chime when a rest ends while the app is open.</p>
      <button className="secondary-action" type="button" onClick={() => void testSound()}>Test sound</button>

      <label className="settings-choice rest-alert-toggle">
        <input
          type="checkbox"
          checked={notifications}
          disabled={unavailable}
          aria-describedby="rest-alert-notifications-help"
          onChange={(event) => void changeNotifications(event.target.checked)}
        />
        <span>Rest timer notifications</span>
      </label>
      <p className="settings-help" id="rest-alert-notifications-help">
        {availability === 'unsupported' && 'Notifications are not available in this browser.'}
        {availability === 'needs-install' && 'On iPhone, add Strong at Home to your Home Screen and open it from there to turn on notifications.'}
        {availability === 'ready' && 'Notifications only appear while the app is still running in the background. iPhone needs the app added to the Home Screen.'}
      </p>
      {message && <p className="settings-help rest-alert-message" role="alert">{message}</p>}
    </div>
  )
}
