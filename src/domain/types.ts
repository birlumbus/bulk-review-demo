export const SETTING_KEYS = [
  'weekday_hours',
  'saturday_hours',
  'sunday_hours',
  'phone',
  'repair_days',
  'booking',
  'notice',
] as const

export type SettingKey = (typeof SETTING_KEYS)[number]

/** Who last wrote a value. Undo uses this to tell its own writes from later ones. */
export type Source =
  | { kind: 'seed' }
  | { kind: 'hand' }
  | { kind: 'batch'; batchId: string }

/** One saved value of one setting, with who wrote it and when. A null value means "removed". */
export interface Revision {
  value: string | null
  source: Source
  at: number
}

export interface Shop {
  id: string
  name: string
  /** A shop that is switched off is hidden from customers. Changing it is flagged as risky. */
  active: boolean
  offReason?: string
  settings: Partial<Record<SettingKey, Revision>>
}

export function revisionOf(shop: Shop, key: SettingKey): Revision | null {
  return shop.settings[key] ?? null
}

export function valueOf(shop: Shop, key: SettingKey): string | null {
  return shop.settings[key]?.value ?? null
}

/** Returns new shop data with one setting's revision replaced. A null revision clears the record. */
export function writeRevision(
  shops: readonly Shop[],
  shopId: string,
  setting: SettingKey,
  revision: Revision | null,
): Shop[] {
  return shops.map((shop) => {
    if (shop.id !== shopId) return shop
    const settings = { ...shop.settings }
    if (revision) settings[setting] = revision
    else delete settings[setting]
    return { ...shop, settings }
  })
}
