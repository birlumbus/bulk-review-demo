import { describe, expect, it } from 'vitest'
import { planRows, summarize, type PlannedRow } from './plan'
import { makeRows, makeShops } from './testing'

const outcomes = (plan: PlannedRow[]) => plan.map((row) => row.outcome)

describe('planRows: the four groups', () => {
  it('files a row that changes a saved value under "will apply", with the old and new value', () => {
    const [row] = planRows(makeRows(['Harbour Street', 'weekday_hours', 'set', '09:00-17:00']), makeShops())

    expect(row).toMatchObject({
      outcome: 'will-apply',
      shop: { id: 'harbour-street' },
      setting: 'weekday_hours',
      before: '09:00–18:00',
      after: '09:00–17:00',
      risks: [],
    })
  })

  it('files a row that adds a value where none is saved under "will apply"', () => {
    const [row] = planRows(makeRows(['Mill Lane', 'notice', 'set', 'Closed on 25 December']), makeShops())

    expect(row).toMatchObject({ outcome: 'will-apply', before: null, after: 'Closed on 25 December' })
  })

  it('compares values after normalising them, so a different spelling of the same value is "no change"', () => {
    const plan = planRows(
      makeRows(['Harbour Street', 'weekday_hours', 'set', '9:00 - 18:00'], ['Mill Lane', 'sunday_hours', 'set', 'CLOSED']),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['no-change', 'no-change'])
    expect(plan[0]?.message).toBe('Already 09:00–18:00.')
  })

  it('files a delete of something that is not there under "no change"', () => {
    const [row] = planRows(makeRows(['Mill Road', 'notice', 'delete', '']), makeShops())

    expect(row).toMatchObject({ outcome: 'no-change', message: 'There is no value to remove.' })
  })

  it('files an unknown shop, an unknown setting and an unknown action under "problems"', () => {
    const plan = planRows(
      makeRows(
        ['Harbor Steet', 'weekday_hours', 'set', '09:00-17:00'],
        ['Mill Lane', 'parking', 'set', 'Behind the shop'],
        ['Mill Lane', 'weekday_hours', 'replace', '09:00-17:00'],
        ['', 'weekday_hours', 'set', '09:00-17:00'],
      ),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['problem', 'problem', 'problem', 'problem'])
    expect(plan.map((row) => row.message)).toEqual([
      'No shop is called “Harbor Steet”.',
      '“parking” is not a setting that can be changed here.',
      '“replace” is not an action. Use set or delete.',
      'The shop column is empty.',
    ])
  })

  it('finds shops and settings by name or id, in any letter case', () => {
    const plan = planRows(
      makeRows(['mill-lane', 'Weekday hours', 'SET', '10:00-16:00'], ['MILL ROAD', 'weekday_hours', '', '10:00-16:00']),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['will-apply', 'will-apply'])
    expect(plan.map((row) => row.shop?.id)).toEqual(['mill-lane', 'mill-road'])
  })
})

describe('planRows: rows that need input', () => {
  it('asks for a value when the file gives none', () => {
    const [row] = planRows(makeRows(['Mill Lane', 'sunday_hours', 'set', '']), makeShops())

    expect(row).toMatchObject({ outcome: 'needs-input', need: { kind: 'value', why: 'missing' } })
  })

  it('asks for a value when the one in the file is not valid, and says why', () => {
    const [row] = planRows(makeRows(['Mill Lane', 'sunday_hours', 'set', '9:00-25:00']), makeShops())

    expect(row).toMatchObject({ outcome: 'needs-input', need: { kind: 'value', why: 'invalid' } })
    expect(row?.message).toContain('“25:00” is not a time of day')
  })

  it('applies the row once the person supplies a valid value', () => {
    const rows = makeRows(['Mill Lane', 'sunday_hours', 'set', ''])
    const [row] = planRows(rows, makeShops(), { fixes: { 2: { value: '11:00-15:00' } } })

    expect(row).toMatchObject({ outcome: 'will-apply', fixed: true, before: 'Closed', after: '11:00–15:00' })
  })

  it('keeps asking when the supplied value is still not valid', () => {
    const rows = makeRows(['Mill Lane', 'sunday_hours', 'set', ''])
    const [row] = planRows(rows, makeShops(), { fixes: { 2: { value: 'lunchtime' } } })

    expect(row).toMatchObject({ outcome: 'needs-input', need: { kind: 'value', why: 'invalid' } })
  })

  it('asks which shop is meant when a name matches more than one', () => {
    const [row] = planRows(makeRows(['Mill', 'weekday_hours', 'set', '10:00-16:00']), makeShops())

    expect(row).toMatchObject({
      outcome: 'needs-input',
      need: {
        kind: 'shop',
        candidates: [
          { id: 'mill-lane', name: 'Mill Lane' },
          { id: 'mill-road', name: 'Mill Road' },
        ],
      },
    })
  })

  it('does not guess a shop from a partial name, even when only one shop matches', () => {
    const [row] = planRows(makeRows(['Riverside', 'weekday_hours', 'set', '10:00-16:00']), makeShops())

    expect(row).toMatchObject({
      outcome: 'needs-input',
      need: { kind: 'shop', candidates: [{ id: 'riverside-arcade', name: 'Riverside Arcade' }] },
    })
  })

  it('applies the row to the shop the person picks', () => {
    const rows = makeRows(['Mill', 'weekday_hours', 'set', '10:00-16:00'])
    const [row] = planRows(rows, makeShops(), { fixes: { 2: { shopId: 'mill-road' } } })

    expect(row).toMatchObject({ outcome: 'will-apply', fixed: true, shop: { id: 'mill-road' }, after: '10:00–16:00' })
  })

  it('asks which row to use when two rows change the same value to different things', () => {
    const plan = planRows(
      makeRows(
        ['Mill Lane', 'weekday_hours', 'set', '10:00-16:00'],
        ['Mill Road', 'weekday_hours', 'set', '10:00-16:00'],
        ['Mill Lane', 'weekday_hours', 'set', '09:30-16:30'],
      ),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['needs-input', 'will-apply', 'needs-input'])
    expect(plan[0]?.need).toEqual({ kind: 'conflict', otherLines: [4] })
    expect(plan[2]?.need).toEqual({ kind: 'conflict', otherLines: [2] })
    expect(plan[0]?.message).toBe('Row 4 also changes weekday hours at Mill Lane, to something different.')
  })

  it('settles a conflict when the other row is excluded', () => {
    const rows = makeRows(
      ['Mill Lane', 'weekday_hours', 'set', '10:00-16:00'],
      ['Mill Lane', 'weekday_hours', 'set', '09:30-16:30'],
    )
    const plan = planRows(rows, makeShops(), { excluded: new Set([3]) })

    expect(plan[0]).toMatchObject({ outcome: 'will-apply', excluded: false, after: '10:00–16:00' })
    expect(plan[1]).toMatchObject({ excluded: true })
    expect(summarize(plan).changes.map((row) => row.line)).toEqual([2])
  })

  it('treats a set and a delete of the same value as a conflict', () => {
    const plan = planRows(
      makeRows(['Harbour Street', 'notice', 'set', 'Closed on 25 December'], ['Harbour Street', 'notice', 'delete', '']),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['needs-input', 'needs-input'])
  })

  it('applies the first of several identical rows and files the repeats under "no change"', () => {
    const plan = planRows(
      makeRows(
        ['Mill Lane', 'weekday_hours', 'set', '10:00-16:00'],
        ['Mill Lane', 'weekday_hours', 'set', '10:00 - 16:00'],
      ),
      makeShops(),
    )

    expect(outcomes(plan)).toEqual(['will-apply', 'no-change'])
    expect(plan[1]?.message).toBe('Repeats row 2.')
  })
})

describe('planRows: excluding rows', () => {
  it('keeps an excluded row in its group but does not count or apply it', () => {
    const rows = makeRows(
      ['Harbour Street', 'weekday_hours', 'set', '09:00-17:00'],
      ['Mill Lane', 'weekday_hours', 'set', '09:00-17:00'],
    )
    const plan = planRows(rows, makeShops(), { excluded: new Set([3]) })
    const summary = summarize(plan)

    expect(plan[1]).toMatchObject({ outcome: 'will-apply', excluded: true })
    expect(summary.counts['will-apply']).toBe(1)
    expect(summary.excluded).toBe(1)
    expect(summary.changes.map((row) => row.line)).toEqual([2])
  })

  it('lets a row that needs input be excluded instead of answered', () => {
    const rows = makeRows(['Mill Lane', 'sunday_hours', 'set', ''])
    const plan = planRows(rows, makeShops(), { excluded: new Set([2]) })

    expect(plan[0]).toMatchObject({ outcome: 'needs-input', excluded: true })
    expect(summarize(plan).counts['needs-input']).toBe(0)
  })

  it('does not mark a problem row as excluded, because it is already left out', () => {
    const rows = makeRows(['Nowhere', 'weekday_hours', 'set', '09:00-17:00'])
    const plan = planRows(rows, makeShops(), { excluded: new Set([2]) })

    expect(plan[0]).toMatchObject({ outcome: 'problem', excluded: false })
    expect(summarize(plan).counts.problem).toBe(1)
  })
})

describe('planRows: risky changes', () => {
  it('flags a delete', () => {
    const [row] = planRows(makeRows(['Harbour Street', 'notice', 'delete', '']), makeShops())

    expect(row).toMatchObject({ outcome: 'will-apply', before: 'Back at 2pm', after: null, risks: ['delete'] })
  })

  it('flags a change to a shop that is switched off', () => {
    const [row] = planRows(makeRows(['Riverside Arcade', 'weekday_hours', 'set', '10:00-16:00']), makeShops())

    expect(row?.risks).toEqual(['shop-off'])
  })

  it('flags hours that close a day which is open now', () => {
    const [row] = planRows(makeRows(['Harbour Street', 'sunday_hours', 'set', 'closed']), makeShops())

    expect(row?.risks).toEqual(['closes-day'])
  })

  it('does not flag "closed" for a day that has no hours saved', () => {
    const [row] = planRows(makeRows(['Mill Road', 'sunday_hours', 'set', 'closed']), makeShops())

    expect(row).toMatchObject({ outcome: 'will-apply', risks: [] })
  })

  it('can flag one change for more than one reason', () => {
    const [row] = planRows(makeRows(['Riverside Arcade', 'sunday_hours', 'set', 'closed']), makeShops())

    expect(row?.risks).toEqual(['shop-off', 'closes-day'])
  })

  it('flags nothing on a row that will not be applied', () => {
    const [row] = planRows(makeRows(['Riverside Arcade', 'weekday_hours', 'set', '10:00-18:00']), makeShops())

    expect(row).toMatchObject({ outcome: 'no-change', risks: [] })
  })
})

describe('planRows: the plan as a whole', () => {
  const rows = makeRows(
    ['Harbour Street', 'weekday_hours', 'set', '09:00-17:00'],
    ['Harbour Street', 'notice', 'delete', ''],
    ['Mill Lane', 'weekday_hours', 'set', '09:00-18:00'],
    ['Mill', 'sunday_hours', 'set', 'closed'],
    ['Nowhere', 'weekday_hours', 'set', '09:00-17:00'],
    ['Riverside Arcade', 'weekday_hours', 'set', '10:00-16:00'],
  )

  it('puts every row in exactly one group and keeps file order', () => {
    const plan = planRows(rows, makeShops())

    expect(plan.map((row) => row.line)).toEqual([2, 3, 4, 5, 6, 7])
    expect(outcomes(plan)).toEqual(['will-apply', 'will-apply', 'no-change', 'needs-input', 'problem', 'will-apply'])
  })

  it('summarises counts, flagged changes and shops touched', () => {
    const summary = summarize(planRows(rows, makeShops()))

    expect(summary.counts).toEqual({ problem: 1, 'needs-input': 1, 'will-apply': 3, 'no-change': 1 })
    expect(summary.flagged).toBe(2)
    expect(summary.shopsTouched).toBe(2)
  })

  it('changes neither the rows nor the shop data', () => {
    const shops = makeShops()
    const before = JSON.stringify({ rows, shops })

    planRows(rows, shops, { fixes: { 5: { shopId: 'mill-lane' } }, excluded: new Set([2]) })

    expect(JSON.stringify({ rows, shops })).toBe(before)
  })
})
