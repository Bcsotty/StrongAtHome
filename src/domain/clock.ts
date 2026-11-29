const MAX_PLAIN_DIGITS = 9

/** Formats whole seconds as "m:ss" (under one hour) or "h:mm:ss". Negative and non-finite values show as 0:00. */
export function formatClock(totalSeconds: number): string {
  const total = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${ss}` : `${minutes}:${ss}`
}

/** Parses "m:ss", "h:mm:ss" or plain whole seconds. Returns undefined for blank or invalid text. */
export function parseClock(text: string): number | undefined {
  const value = text.trim()
  if (new RegExp(`^\\d{1,${MAX_PLAIN_DIGITS}}$`).test(value)) return Number(value)
  const hms = /^(\d{1,4}):([0-5]\d):([0-5]\d)$/.exec(value)
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3])
  const ms = /^(\d{1,5}):([0-5]\d)$/.exec(value)
  if (ms) return Number(ms[1]) * 60 + Number(ms[2])
  return undefined
}
