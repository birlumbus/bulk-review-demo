const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
const numberFormat = new Intl.NumberFormat('en-GB')

export function formatDate(at: number): string {
  return dateFormat.format(at)
}

export function formatDateTime(at: number): string {
  return `${dateFormat.format(at)}, ${timeFormat.format(at)}`
}

/** "1 row", "3 rows", "1,204 rows". */
export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${numberFormat.format(n)} ${n === 1 ? singular : plural}`
}

/** Joins phrases as "a, b and c". */
export function listOf(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}
