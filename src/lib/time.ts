const PAKISTAN_TIME_ZONE = 'Asia/Karachi'

/** Format an actual timestamp consistently in Pakistan Standard Time. */
export function formatPktTime(value: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: PAKISTAN_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(value)
}

/** Format date + time in Pakistan Standard Time, preserving the existing pill style. */
export function formatPktDateTime(value: Date): string {
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: PAKISTAN_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(value).replaceAll('/', '-')

  return `${date} — ${formatPktTime(value)}`
}
