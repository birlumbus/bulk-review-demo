import { applyBatch, editByHand, type Batch } from './apply'
import { readChangeFile } from './csv'
import { planRows } from './plan'
import { DAY_MS } from './undo'
import type { SettingKey, Shop } from './types'

/**
 * Starting data for the demo: eight made-up bike shops and two batches that
 * were "already applied", so the undo rules can be seen straight away. One of
 * those batches is past its 30 days; the other has a value that was edited by
 * hand afterwards.
 */

export interface DemoData {
  shops: Shop[]
  batches: Batch[]
}

type SeedValues = Record<SettingKey, string | null>

const BASE: { id: string; name: string; active: boolean; offReason?: string; values: SeedValues }[] = [
  {
    id: 'harbour-street',
    name: 'Harbour Street',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: '10:00–16:00',
      phone: '01632 960 101',
      repair_days: '3',
      booking: 'on',
      notice: null,
    },
  },
  {
    id: 'mill-lane',
    name: 'Mill Lane',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: 'Closed',
      phone: '01632 960 102',
      repair_days: '3',
      booking: 'on',
      notice: null,
    },
  },
  {
    id: 'mill-road',
    name: 'Mill Road',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: 'Closed',
      phone: '01632 960 103',
      repair_days: '4',
      booking: 'off',
      notice: null,
    },
  },
  {
    id: 'old-quay',
    name: 'Old Quay',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: '10:00–16:00',
      phone: '01632 960 104',
      repair_days: '3',
      booking: 'on',
      notice: null,
    },
  },
  {
    id: 'station-yard',
    name: 'Station Yard',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: 'Closed',
      phone: '01632 960 105',
      repair_days: '2',
      booking: 'on',
      notice: null,
    },
  },
  {
    id: 'northgate',
    name: 'Northgate',
    active: true,
    values: {
      weekday_hours: '09:30–17:30',
      saturday_hours: '09:00–17:00',
      sunday_hours: 'Closed',
      phone: '01632 960 106',
      repair_days: '5',
      booking: 'off',
      notice: null,
    },
  },
  {
    id: 'castle-hill',
    name: 'Castle Hill',
    active: true,
    values: {
      weekday_hours: '09:00–18:00',
      saturday_hours: '09:00–17:00',
      sunday_hours: '10:00–16:00',
      phone: '01632 960 107',
      repair_days: '4',
      booking: 'off',
      notice: null,
    },
  },
  {
    id: 'riverside-arcade',
    name: 'Riverside Arcade',
    active: false,
    offReason: 'Closed for a refit',
    values: {
      weekday_hours: '10:00–18:00',
      saturday_hours: '10:00–17:00',
      sunday_hours: '10:00–16:00',
      phone: '01632 960 108',
      repair_days: '5',
      booking: 'off',
      notice: 'Closed for a refit until spring',
    },
  },
]

const AUTUMN_HOURS = `shop,setting,action,value
Station Yard,weekday_hours,set,08:00-18:30
Northgate,saturday_hours,set,10:00-16:00
Old Quay,notice,set,Late opening on Thursdays until 20:00
Castle Hill,sunday_hours,set,closed
`

const REPAIR_TURNAROUND = `shop,setting,action,value
Harbour Street,repair_days,set,2
Mill Lane,repair_days,set,2
Old Quay,repair_days,set,4
Northgate,repair_days,set,3
`

function baseShops(at: number): Shop[] {
  return BASE.map(({ values, ...shop }) => {
    const settings: Shop['settings'] = {}
    for (const [key, value] of Object.entries(values) as [SettingKey, string | null][]) {
      if (value !== null) settings[key] = { value, source: { kind: 'seed' }, at }
    }
    return { ...shop, settings }
  })
}

function seedBatch(shops: Shop[], id: string, fileName: string, text: string, at: number) {
  const read = readChangeFile(fileName, text)
  if (!read.ok) throw new Error(read.error)
  return applyBatch(shops, planRows(read.file.rows, shops), { id, fileName, at })
}

export function createSeed(now: number): DemoData {
  const autumn = seedBatch(baseShops(now - 200 * DAY_MS), 'seed-autumn-hours', 'autumn-hours.csv', AUTUMN_HOURS, now - 41 * DAY_MS)
  const repairs = seedBatch(autumn.shops, 'seed-repair-turnaround', 'repair-turnaround.csv', REPAIR_TURNAROUND, now - 12 * DAY_MS)
  // Three days ago someone changed Old Quay's turnaround by hand, after the batch.
  const shops = editByHand(repairs.shops, 'old-quay', 'repair_days', '5', now - 3 * DAY_MS)
  return { shops, batches: [repairs.batch, autumn.batch] }
}
