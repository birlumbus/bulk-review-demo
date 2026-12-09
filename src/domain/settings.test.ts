import { describe, expect, it } from 'vitest'
import { checkValue, displayValue, findSetting } from './settings'

describe('checkValue', () => {
  it.each([
    ['9-17', '09:00–17:00'],
    ['09:00-17:30', '09:00–17:30'],
    ['9:00 to 18:00', '09:00–18:00'],
    ['08:30 – 12:00', '08:30–12:00'],
    ['Closed', 'Closed'],
  ])('normalises hours %j to %j', (raw, value) => {
    expect(checkValue('weekday_hours', raw)).toEqual({ ok: true, value })
  })

  it.each(['9:00-25:00', '17:00-09:00', '09:00-09:00', 'mornings', '09:00', '9:75-10:00'])(
    'rejects hours %j',
    (raw) => {
      expect(checkValue('weekday_hours', raw).ok).toBe(false)
    },
  )

  it('normalises phone numbers so spacing does not matter', () => {
    expect(checkValue('phone', '01632960105')).toEqual({ ok: true, value: '01632 960 105' })
    expect(checkValue('phone', '01632 960 105')).toEqual({ ok: true, value: '01632 960 105' })
    expect(checkValue('phone', '+44 1632 960105')).toEqual({ ok: true, value: '+441632960105' })
  })

  it('rejects phone numbers with letters or too few digits', () => {
    expect(checkValue('phone', 'call the shop').ok).toBe(false)
    expect(checkValue('phone', '12345').ok).toBe(false)
  })

  it('accepts a whole number of days from 1 to 30', () => {
    expect(checkValue('repair_days', '3')).toEqual({ ok: true, value: '3' })
    expect(checkValue('repair_days', '5 days')).toEqual({ ok: true, value: '5' })
    expect(checkValue('repair_days', '0').ok).toBe(false)
    expect(checkValue('repair_days', '31').ok).toBe(false)
    expect(checkValue('repair_days', 'three').ok).toBe(false)
    expect(checkValue('repair_days', '2.5').ok).toBe(false)
  })

  it('reads on and off in a few common spellings', () => {
    expect(checkValue('booking', 'YES')).toEqual({ ok: true, value: 'on' })
    expect(checkValue('booking', 'off')).toEqual({ ok: true, value: 'off' })
    expect(checkValue('booking', 'maybe').ok).toBe(false)
  })

  it('limits a notice to 120 characters', () => {
    expect(checkValue('notice', '  Closed   on Monday ')).toEqual({ ok: true, value: 'Closed on Monday' })
    expect(checkValue('notice', 'x'.repeat(121))).toEqual({
      ok: false,
      message: 'A notice can be up to 120 characters. This one is 121.',
    })
  })

  it('rejects an empty value for every setting', () => {
    expect(checkValue('notice', '   ').ok).toBe(false)
  })
})

describe('findSetting', () => {
  it('finds a setting by key or label', () => {
    expect(findSetting('weekday_hours')?.key).toBe('weekday_hours')
    expect(findSetting('Weekday Hours')?.key).toBe('weekday_hours')
    expect(findSetting('repair turnaround')?.key).toBe('repair_days')
    expect(findSetting('parking')).toBeUndefined()
  })
})

describe('displayValue', () => {
  it('shows values the way a person would read them', () => {
    expect(displayValue('repair_days', '1')).toBe('1 day')
    expect(displayValue('repair_days', '4')).toBe('4 days')
    expect(displayValue('booking', 'on')).toBe('On')
    expect(displayValue('notice', null)).toBe('Not set')
  })
})
