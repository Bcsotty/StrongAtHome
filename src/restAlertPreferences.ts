/** Device-specific rest alert preferences. Kept in localStorage only: they are not part of backups. */
export const REST_SOUND_STORAGE_KEY = 'strong-at-home-rest-sound'
export const REST_NOTIFICATIONS_STORAGE_KEY = 'strong-at-home-rest-notifications'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, enabled: boolean) {
  try { localStorage.setItem(key, String(enabled)) } catch { /* best effort: the preference just will not persist */ }
}

/** On by default: only an explicit "false" turns the sound off. */
export const readRestSoundEnabled = (): boolean => read(REST_SOUND_STORAGE_KEY) !== 'false'
export const writeRestSoundEnabled = (enabled: boolean) => write(REST_SOUND_STORAGE_KEY, enabled)

/** Off by default: only an explicit "true" turns notifications on. */
export const readRestNotificationsEnabled = (): boolean => read(REST_NOTIFICATIONS_STORAGE_KEY) === 'true'
export const writeRestNotificationsEnabled = (enabled: boolean) => write(REST_NOTIFICATIONS_STORAGE_KEY, enabled)
