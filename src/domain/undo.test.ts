import { describe, expect, it } from 'vitest'
import { applyBatch, editByHand } from './apply'
import type { FileRow } from './csv'
import { planRows } from './plan'
import { makeRows, makeShops } from './testing'
import { valueOf, type Shop } from './types'
import { DAY_MS, planUndo, undoBatch, undoStatus } from './undo'

const T0 = Date.UTC(2026, 0, 1)

function apply(shops: Shop[], rows: FileRow[], id: string, at: number) {
  return applyBatch(shops, planRows(rows, shops), { id, fileName: `${id}.csv`, at })
}

/** One batch that replaces a value, adds a value and deletes a value. */
function applyMixedBatch() {
  const rows = makeRows(
    ['Harbour Street', 'weekday_hours', 'set', '09:00-17:00'],
    ['Mill Lane', 'notice', 'set', 'Closed on 25 December'],
    ['Harbour Street', 'notice', 'delete', ''],
  )
  return apply(makeShops(), rows, 'a', T0)
}

const shopIn = (shops: Shop[], id: string) => shops.find((shop) => shop.id === id) as Shop

describe('applyBatch', () => {
  it('writes only the rows that will apply and are not excluded', () => {
    const shops = makeShops()
    const rows = makeRows(
      ['Harbour Street', 'weekday_hours', 'set', '09:00-17:00'],
      ['Mill Lane', 'weekday_hours', 'set', '09:00-17:00'],
      ['Mill Road', 'weekday_hours', 'set', '09:00-18:00'],
      ['Mill', 'sunday_hours', 'set', 'closed'],
      ['Nowhere', 'weekday_hours', 'set', '09:00-17:00'],
    )
    const plan = planRows(rows, shops, { excluded: new Set([3]) })
    const result = applyBatch(shops, plan, { id: 'a', fileName: 'a.csv', at: T0 })

    expect(result.batch.changes.map((change) => change.line)).toEqual([2])
    expect(result.batch.leftOut).toEqual({ problems: 1, needsInput: 1, excluded: 1, noChange: 1 })
    expect(valueOf(shopIn(result.shops, 'harbour-street'), 'weekday_hours')).toBe('09:00–17:00')
    expect(valueOf(shopIn(result.shops, 'mill-lane'), 'weekday_hours')).toBe('09:00–18:00')
  })

  it('records the revision each change replaced, and leaves the old data untouched', () => {
    const shops = makeShops()
    const before = JSON.stringify(shops)
    const { batch } = apply(shops, makeRows(['Harbour Street', 'weekday_hours', 'set', '09:00-17:00']), 'a', T0)

    expect(batch.changes[0]?.before).toEqual({ value: '09:00–18:00', source: { kind: 'seed' }, at: 0 })
    expect(JSON.stringify(shops)).toBe(before)
  })
})

describe('undoBatch: putting values back', () => {
  it('restores a replaced value, removes an added value and brings back a deleted value', () => {
    const applied = applyMixedBatch()
    expect(valueOf(shopIn(applied.shops, 'harbour-street'), 'notice')).toBeNull()

    const undone = undoBatch(applied.shops, applied.batch, T0 + DAY_MS)

    expect(undone.shops).toEqual(makeShops())
    expect(undone.batch.undone).toEqual({ at: T0 + DAY_MS, restored: [2, 3, 4], skipped: [] })
  })

  it('cannot undo the same batch twice', () => {
    const applied = applyMixedBatch()
    const undone = undoBatch(applied.shops, applied.batch, T0 + DAY_MS)

    expect(() => undoBatch(undone.shops, undone.batch, T0 + 2 * DAY_MS)).toThrow('already been undone')
  })
})

describe('undoBatch: the 30-day window', () => {
  it('is available up to and including day 30, with the days left', () => {
    const { batch } = applyMixedBatch()

    expect(undoStatus(batch, T0)).toEqual({ state: 'available', until: T0 + 30 * DAY_MS, daysLeft: 30 })
    expect(undoStatus(batch, T0 + 12 * DAY_MS + 1)).toMatchObject({ state: 'available', daysLeft: 18 })
    expect(undoStatus(batch, T0 + 30 * DAY_MS)).toMatchObject({ state: 'available', daysLeft: 0 })
  })

  it('expires after day 30', () => {
    const { batch } = applyMixedBatch()

    expect(undoStatus(batch, T0 + 30 * DAY_MS + 1)).toEqual({ state: 'expired', endedAt: T0 + 30 * DAY_MS })
  })

  it('refuses to undo an expired batch and changes nothing', () => {
    const applied = applyMixedBatch()
    const before = JSON.stringify(applied.shops)

    expect(() => undoBatch(applied.shops, applied.batch, T0 + 31 * DAY_MS)).toThrow('only available for 30 days')
    expect(JSON.stringify(applied.shops)).toBe(before)
  })

  it('reports an undone batch as undone, even after the window has passed', () => {
    const applied = applyMixedBatch()
    const undone = undoBatch(applied.shops, applied.batch, T0 + DAY_MS)

    expect(undoStatus(undone.batch, T0 + 90 * DAY_MS)).toEqual({ state: 'undone', at: T0 + DAY_MS })
  })
})

describe('undoBatch: never overwriting a later edit', () => {
  it('skips a value that was edited by hand after the batch, and keeps the newer value', () => {
    const applied = applyMixedBatch()
    const edited = editByHand(applied.shops, 'harbour-street', 'weekday_hours', '08:00–16:00', T0 + 2 * DAY_MS)

    const undone = undoBatch(edited, applied.batch, T0 + 5 * DAY_MS)

    expect(valueOf(shopIn(undone.shops, 'harbour-street'), 'weekday_hours')).toBe('08:00–16:00')
    expect(undone.batch.undone?.restored).toEqual([3, 4])
    expect(undone.batch.undone?.skipped).toEqual([
      {
        line: 2,
        shopId: 'harbour-street',
        shopName: 'Harbour Street',
        setting: 'weekday_hours',
        kept: '08:00–16:00',
        reason: { kind: 'edited-by-hand', at: T0 + 2 * DAY_MS },
      },
    ])
  })

  it('still restores the other rows of the batch when one is skipped', () => {
    const applied = applyMixedBatch()
    const edited = editByHand(applied.shops, 'harbour-street', 'weekday_hours', '08:00–16:00', T0 + 2 * DAY_MS)

    const undone = undoBatch(edited, applied.batch, T0 + 5 * DAY_MS)

    expect(valueOf(shopIn(undone.shops, 'mill-lane'), 'notice')).toBeNull()
    expect(valueOf(shopIn(undone.shops, 'harbour-street'), 'notice')).toBe('Back at 2pm')
  })

  it('skips a value that a person removed after the batch added it', () => {
    const applied = applyMixedBatch()
    const edited = editByHand(applied.shops, 'mill-lane', 'notice', null, T0 + DAY_MS)

    const plan = planUndo(applied.batch, edited)

    expect(plan.skip).toMatchObject([{ line: 3, kept: null, reason: { kind: 'edited-by-hand' } }])
  })

  it('skips a value that a person set again after the batch deleted it', () => {
    const applied = applyMixedBatch()
    const edited = editByHand(applied.shops, 'harbour-street', 'notice', 'Back at 3pm', T0 + DAY_MS)

    const undone = undoBatch(edited, applied.batch, T0 + 2 * DAY_MS)

    expect(valueOf(shopIn(undone.shops, 'harbour-street'), 'notice')).toBe('Back at 3pm')
    expect(undone.batch.undone?.skipped.map((skip) => skip.line)).toEqual([4])
  })

  it('skips a value that a later batch changed, and names that batch', () => {
    const first = applyMixedBatch()
    const second = apply(first.shops, makeRows(['Harbour Street', 'weekday_hours', 'set', '10:00-16:00']), 'b', T0 + DAY_MS)

    const undone = undoBatch(second.shops, first.batch, T0 + 2 * DAY_MS)

    expect(valueOf(shopIn(undone.shops, 'harbour-street'), 'weekday_hours')).toBe('10:00–16:00')
    expect(undone.batch.undone?.skipped).toMatchObject([
      { line: 2, kept: '10:00–16:00', reason: { kind: 'changed-by-batch', batchId: 'b', at: T0 + DAY_MS } },
    ])
  })

  it('does not count saving the same value again as a later edit', () => {
    const applied = applyMixedBatch()
    const resaved = editByHand(applied.shops, 'harbour-street', 'weekday_hours', '09:00–17:00', T0 + DAY_MS)

    expect(planUndo(applied.batch, resaved).skip).toEqual([])
  })

  it('counts an edit as later even when it puts back the value the batch replaced', () => {
    const applied = applyMixedBatch()
    const edited = editByHand(applied.shops, 'harbour-street', 'weekday_hours', '09:00–18:00', T0 + DAY_MS)

    expect(planUndo(applied.batch, edited).skip.map((skip) => skip.line)).toEqual([2])
  })

  it('previews an undo without changing anything', () => {
    const applied = applyMixedBatch()
    const before = JSON.stringify(applied)

    const plan = planUndo(applied.batch, applied.shops)

    expect(plan.restore.map((change) => change.line)).toEqual([2, 3, 4])
    expect(JSON.stringify(applied)).toBe(before)
  })
})

describe('undoBatch: more than one batch', () => {
  const firstRows = makeRows(['Harbour Street', 'weekday_hours', 'set', '09:00-17:00'])
  const secondRows = makeRows(['Harbour Street', 'weekday_hours', 'set', '10:00-16:00'])

  it('undoes the later batch first and then the earlier one, back to the original value', () => {
    const first = apply(makeShops(), firstRows, 'a', T0)
    const second = apply(first.shops, secondRows, 'b', T0 + DAY_MS)

    const afterSecond = undoBatch(second.shops, second.batch, T0 + 2 * DAY_MS)
    expect(valueOf(shopIn(afterSecond.shops, 'harbour-street'), 'weekday_hours')).toBe('09:00–17:00')

    const afterFirst = undoBatch(afterSecond.shops, first.batch, T0 + 3 * DAY_MS)
    expect(afterFirst.batch.undone?.skipped).toEqual([])
    expect(afterFirst.shops).toEqual(makeShops())
  })

  it('leaves the later batch in place when the earlier one is undone first', () => {
    const first = apply(makeShops(), firstRows, 'a', T0)
    const second = apply(first.shops, secondRows, 'b', T0 + DAY_MS)

    const afterFirst = undoBatch(second.shops, first.batch, T0 + 2 * DAY_MS)

    expect(afterFirst.batch.undone?.restored).toEqual([])
    expect(valueOf(shopIn(afterFirst.shops, 'harbour-street'), 'weekday_hours')).toBe('10:00–16:00')
    expect(planUndo(second.batch, afterFirst.shops).restore.map((change) => change.line)).toEqual([2])
  })
})
