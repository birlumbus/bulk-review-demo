import type { SettingKey } from './types'

export type SettingKind = 'hours' | 'phone' | 'days' | 'toggle' | 'text'

export interface SettingDef {
  key: SettingKey
  label: string
  kind: SettingKind
  /** The label as it reads in the middle of a sentence. */
  phrase: string
  /** Shown under an input as a format hint. */
  hint: string
}

const HOURS_HINT = 'For example 09:00-17:30, or closed'

export const SETTINGS: readonly SettingDef[] = [
  { key: 'weekday_hours', label: 'Weekday hours', phrase: 'weekday hours', kind: 'hours', hint: HOURS_HINT },
  { key: 'saturday_hours', label: 'Saturday hours', phrase: 'Saturday hours', kind: 'hours', hint: HOURS_HINT },
  { key: 'sunday_hours', label: 'Sunday hours', phrase: 'Sunday hours', kind: 'hours', hint: HOURS_HINT },
  { key: 'phone', label: 'Phone', phrase: 'phone number', kind: 'phone', hint: 'For example 01632 960 100' },
  { key: 'repair_days', label: 'Repair turnaround', phrase: 'repair turnaround', kind: 'days', hint: 'A number of days, from 1 to 30' },
  { key: 'booking', label: 'Online booking', phrase: 'online booking', kind: 'toggle', hint: 'on or off' },
  { key: 'notice', label: 'Shop notice', phrase: 'shop notice', kind: 'text', hint: 'Up to 120 characters' },
]

export const CLOSED = 'Closed'
export const NOTICE_MAX = 120

const byKey = new Map(SETTINGS.map((def) => [def.key, def]))

export function settingDef(key: SettingKey): SettingDef {
  const def = byKey.get(key)
  if (!def) throw new Error(`Unknown setting: ${key}`)
  return def
}

/** Lower-case, and treat spaces, hyphens and underscores as the same thing. */
export function looseKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
}

/** Finds a setting by its key ("weekday_hours") or its label ("Weekday hours"). */
export function findSetting(text: string): SettingDef | undefined {
  const wanted = looseKey(text)
  if (!wanted) return undefined
  return SETTINGS.find((def) => looseKey(def.key) === wanted || looseKey(def.label) === wanted)
}

export type Checked = { ok: true; value: string } | { ok: false; message: string }

const bad = (message: string): Checked => ({ ok: false, message })
const good = (value: string): Checked => ({ ok: true, value })

/** Minutes since midnight, or null when the text is not a time of day. */
function parseTime(text: string): number | null {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2] ?? '0')
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

function formatTime(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0')
  const m = String(minutes % 60).padStart(2, '0')
  return `${h}:${m}`
}

function checkHours(raw: string): Checked {
  const text = raw.trim()
  if (/^closed$/i.test(text)) return good(CLOSED)

  const parts = text.split(/\s*(?:[-–—]|\bto\b)\s*/i)
  const [openText, closeText] = parts
  if (parts.length !== 2 || !openText || !closeText) {
    return bad('Hours need an opening and a closing time, like 09:00-17:30, or the word closed.')
  }

  const open = parseTime(openText)
  const close = parseTime(closeText)
  if (open === null) return bad(`“${openText}” is not a time of day. Use 24-hour times like 09:00-17:30.`)
  if (close === null) return bad(`“${closeText}” is not a time of day. Use 24-hour times like 09:00-17:30.`)
  if (close <= open) return bad('The closing time has to be later than the opening time.')

  return good(`${formatTime(open)}–${formatTime(close)}`)
}

function checkPhone(raw: string): Checked {
  const text = raw.trim()
  if (/[^\d\s()+.-]/.test(text)) return bad('A phone number can only have digits, spaces and a leading +.')
  const digits = text.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return bad('A phone number needs 7 to 15 digits.')
  if (text.startsWith('+')) return good(`+${digits}`)
  if (/^0\d{10}$/.test(digits)) return good(`${digits.slice(0, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`)
  return good(digits)
}

function checkDays(raw: string): Checked {
  const match = /^(\d+)\s*(?:days?)?$/i.exec(raw.trim())
  const days = match ? Number(match[1]) : NaN
  if (!Number.isInteger(days) || days < 1 || days > 30) return bad('Use a whole number of days, from 1 to 30.')
  return good(String(days))
}

function checkToggle(raw: string): Checked {
  const text = raw.trim().toLowerCase()
  if (['on', 'yes', 'true'].includes(text)) return good('on')
  if (['off', 'no', 'false'].includes(text)) return good('off')
  return bad('Use on or off.')
}

function checkText(raw: string): Checked {
  const text = raw.trim().replace(/\s+/g, ' ')
  if (text.length > NOTICE_MAX) {
    return bad(`A notice can be up to ${NOTICE_MAX} characters. This one is ${text.length}.`)
  }
  return good(text)
}

/**
 * Checks a value for a setting and returns it in the one form that is saved,
 * so "9:00-18:00" and "09:00–18:00" compare as equal.
 */
export function checkValue(key: SettingKey, raw: string): Checked {
  if (raw.trim() === '') return bad('A value is needed.')
  switch (settingDef(key).kind) {
    case 'hours':
      return checkHours(raw)
    case 'phone':
      return checkPhone(raw)
    case 'days':
      return checkDays(raw)
    case 'toggle':
      return checkToggle(raw)
    case 'text':
      return checkText(raw)
  }
}

/** How a saved value is shown to a person. */
export function displayValue(key: SettingKey, value: string | null): string {
  if (value === null) return 'Not set'
  switch (settingDef(key).kind) {
    case 'days':
      return value === '1' ? '1 day' : `${value} days`
    case 'toggle':
      return value === 'on' ? 'On' : 'Off'
    default:
      return value
  }
}
