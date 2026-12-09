import { describe, expect, it } from 'vitest'
import { readChangeFile } from './csv'
import { planRows, summarize } from './plan'
import { SAMPLES } from './samples'
import { createSeed } from './seed'
import { planUndo, undoStatus } from './undo'

const NOW = Date.UTC(2026, 11, 9, 12)

function planSample(name: string) {
  const sample = SAMPLES.find((candidate) => candidate.name === name)
  if (!sample) throw new Error(`No sample called ${name}`)
  const read = readChangeFile(sample.name, sample.text)
  if (!read.ok) throw new Error(read.error)
  return planRows(read.file.rows, createSeed(NOW).shops)
}

const linesIn = (plan: ReturnType<typeof planSample>, outcome: string) =>
  plan.filter((row) => row.outcome === outcome).map((row) => row.line)

/** The sample files are part of the demo's design, so their plans are pinned here. */
describe('sample files against the starting data', () => {
  it('winter-hours.csv has rows in all four groups and three flagged changes', () => {
    const plan = planSample('winter-hours.csv')
    const summary = summarize(plan)

    expect(summary.counts).toEqual({ problem: 2, 'needs-input': 5, 'will-apply': 10, 'no-change': 2 })
    expect(linesIn(plan, 'problem')).toEqual([15, 16])
    expect(linesIn(plan, 'needs-input')).toEqual([6, 10, 11, 12, 13])
    expect(linesIn(plan, 'no-change')).toEqual([5, 17])
    expect(plan.filter((row) => row.risks.length > 0).map((row) => [row.line, row.risks])).toEqual([
      [3, ['closes-day']],
      [8, ['delete']],
      [14, ['shop-off']],
    ])
    expect(plan.filter((row) => row.need).map((row) => row.need?.kind)).toEqual(['shop', 'value', 'conflict', 'conflict', 'value'])
  })

  it('contact-details.csv is clean: everything applies except one row that is already up to date', () => {
    const summary = summarize(planSample('contact-details.csv'))

    expect(summary.counts).toEqual({ problem: 0, 'needs-input': 0, 'will-apply': 6, 'no-change': 1 })
    expect(summary.flagged).toBe(0)
  })

  it('holiday-closures.csv is messy: quoted commas are read, and mistakes are sorted into groups', () => {
    const plan = planSample('holiday-closures.csv')

    expect(summarize(plan).counts).toEqual({ problem: 3, 'needs-input': 3, 'will-apply': 5, 'no-change': 2 })
    expect(plan[0]).toMatchObject({ outcome: 'will-apply', after: 'Closed on 25, 26 December and 1 January' })
    expect(plan.find((row) => row.line === 11)?.risks).toEqual(['delete', 'shop-off'])
  })
})

describe('starting data', () => {
  it('has one batch past its 30 days and one that can still be undone', () => {
    const { batches } = createSeed(NOW)

    expect(batches.map((batch) => [batch.fileName, undoStatus(batch, NOW).state])).toEqual([
      ['repair-turnaround.csv', 'available'],
      ['autumn-hours.csv', 'expired'],
    ])
  })

  it('has one value edited by hand after the newer batch, which an undo would skip', () => {
    const { shops, batches } = createSeed(NOW)
    const plan = planUndo(batches[0]!, shops)

    expect(plan.restore).toHaveLength(3)
    expect(plan.skip).toMatchObject([{ shopName: 'Old Quay', setting: 'repair_days', kept: '5', reason: { kind: 'edited-by-hand' } }])
  })
})
