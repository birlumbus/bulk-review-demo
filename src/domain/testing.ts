import type { FileRow } from './csv'
import type { SettingKey, Shop } from './types'

/** Small fixtures shared by the rule tests. */

export function makeShop(
  id: string,
  name: string,
  values: Partial<Record<SettingKey, string>>,
  active = true,
): Shop {
  const settings: Shop['settings'] = {}
  for (const [key, value] of Object.entries(values) as [SettingKey, string][]) {
    settings[key] = { value, source: { kind: 'seed' }, at: 0 }
  }
  return { id, name, active, settings }
}

export function makeShops(): Shop[] {
  return [
    makeShop('harbour-street', 'Harbour Street', {
      weekday_hours: '09:00–18:00',
      sunday_hours: '10:00–16:00',
      repair_days: '3',
      notice: 'Back at 2pm',
    }),
    makeShop('mill-lane', 'Mill Lane', { weekday_hours: '09:00–18:00', sunday_hours: 'Closed' }),
    makeShop('mill-road', 'Mill Road', { weekday_hours: '09:00–18:00' }),
    makeShop('riverside-arcade', 'Riverside Arcade', { weekday_hours: '10:00–18:00', sunday_hours: '10:00–16:00' }, false),
  ]
}

/** Builds file rows from [shop, setting, action, value] lists. The first row is row 2, as in a spreadsheet. */
export function makeRows(...specs: [shop: string, setting: string, action: string, value: string][]): FileRow[] {
  return specs.map(([shop, setting, action, value], index) => ({
    line: index + 2,
    shop,
    setting,
    action,
    value,
    note: '',
  }))
}
