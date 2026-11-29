const MAX_RELATIVE_DAYS = 30
const dateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

/** Whole local calendar days from `from` to `to` (DST-safe: compares calendar dates, not milliseconds). */
function calendarDaysBetween(from: Date, to: Date): number {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((end - start) / 86_400_000)
}

/** "Today", "Yesterday", "N days ago" (up to 30), then a calendar date. Invalid input gives "Never". */
export function formatRelativeDays(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return 'Never'
  const days = calendarDaysBetween(then, now)
  if (days <= 0) return 'Today' // Includes small clock skews into the future.
  if (days === 1) return 'Yesterday'
  if (days <= MAX_RELATIVE_DAYS) return `${days} days ago`
  return dateFormat.format(then)
}

/** The value shown after "Last performed:" for a template. */
export function formatLastPerformed(iso: string | undefined, now: Date = new Date()): string {
  return iso === undefined ? 'Never' : formatRelativeDays(iso, now)
}
