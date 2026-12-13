import { describe, expect, it } from 'vitest'
import { readChangeFile } from './csv'
import { fleetLoad, planRows, projectLoads, summarize, type Fixes } from './plan'
import { SAMPLES } from './samples'
import { HAND_EDITED, REGIONS, createSeed } from './seed'
import { TOO_MANY, loadOf } from './types'
import { planUndo, undoStatus } from './undo'

/**
 * These tests pin what each sample file does against the starting data, so a
 * change to either that breaks the demo's story shows up here.
 */

const NOW = Date.UTC(2026, 11, 14, 10)
const seed = createSeed(NOW)

function planSample(name: string, options: { fixes?: Fixes; excluded?: number[] } = {}) {
  const sample = SAMPLES.find((each) => each.name === name)
  if (!sample) throw new Error(`No sample called ${name}`)
  const read = readChangeFile(sample.name, sample.text)
  if (!read.ok) throw new Error(read.error)
  return planRows(read.file.rows, seed.agents, { fixes: options.fixes, excluded: new Set(options.excluded) })
}

describe('sample files against the starting data', () => {
  it('december-changes.csv has rows in all four groups, and takes nine agents to the limit', () => {
    const plan = planSample('december-changes.csv')
    const summary = summarize(plan)

    expect(plan.map((row) => row.outcome)).toEqual([
      'will-apply',
      'needs-input',
      'will-apply',
      'will-apply',
      'needs-input',
      'will-apply',
      'no-change',
      'problem',
      'needs-input',
      'problem',
    ])
    expect(summary).toMatchObject({ changes: 557, agentsTouched: 318, flagged: 2 })
    expect(plan.map((row) => row.need?.kind)).toEqual([undefined, 'differs', undefined, undefined, 'agents', undefined, undefined, undefined, 'wording', undefined])
    expect(plan[1]!.variants.map((variant) => variant.agentIds.length)).toEqual([8, 4])
    expect(plan[2]!.risks).toEqual([
      { risk: 'every-reply', agents: 120 },
      { risk: 'too-many', agents: 9 },
    ])
    expect(plan[3]!.risks).toEqual([{ risk: 'delete', agents: 115 }])
    expect(fleetLoad(projectLoads(seed.agents, plan))).toEqual({ now: 5, after: 14, pushed: 9 })
  })

  it('december-changes.csv applies seven rows once its three questions are answered', () => {
    const open = planSample('december-changes.csv')
    const [own, other] = open[1]!.variants
    const plan = planSample('december-changes.csv', {
      fixes: {
        3: { variants: { [own!.id]: 'replace', [other!.id]: 'keep' } },
        6: { targets: { 'branch 16': 'agent:branch-161' } },
        10: { text: 'Ask for the voucher code.' },
      },
    })

    expect(summarize(plan)).toMatchObject({
      counts: { problem: 2, 'needs-input': 0, 'will-apply': 7, 'no-change': 1 },
      changes: 935,
      agentsTouched: 336,
    })
    expect(plan[1]!.counts).toMatchObject({ change: 332, kept: 4 })
  })

  it('new-customer-wording.csv is clean: every row applies and nothing is flagged', () => {
    const summary = summarize(planSample('new-customer-wording.csv'))

    expect(summary.counts).toEqual({ problem: 0, 'needs-input': 0, 'will-apply': 3, 'no-change': 0 })
    expect(summary).toMatchObject({ changes: 70, flagged: 0 })
  })

  it('christmas-closure.csv has two rows that contradict each other and one that repeats another', () => {
    const plan = planSample('christmas-closure.csv')

    expect(plan.map((row) => row.outcome)).toEqual(['will-apply', 'needs-input', 'needs-input', 'no-change', 'will-apply'])
    expect(plan[1]!.need).toEqual({ kind: 'conflict', otherLines: [4], agents: 64 })
    expect(plan[3]!.message).toBe('Repeats row 2.')

    const settled = planSample('christmas-closure.csv', { excluded: [3] })
    expect(summarize(settled)).toMatchObject({ counts: { 'needs-input': 0, 'will-apply': 3 }, excluded: 1 })
  })
})

describe('starting data', () => {
  it('has 336 agents with different names, in six regions', () => {
    expect(seed.agents).toHaveLength(336)
    expect(new Set(seed.agents.map((agent) => agent.id)).size).toBe(336)
    for (const [region, branches] of REGIONS) {
      expect(seed.agents.filter((agent) => agent.region === region)).toHaveLength(branches)
    }
  })

  it('has five agents at or past the limit for every-reply instructions', () => {
    expect(seed.agents.filter((agent) => loadOf(agent) >= TOO_MANY)).toHaveLength(5)
  })

  it('is the same on every load', () => {
    expect(createSeed(NOW)).toEqual(seed)
  })

  it('has one batch past its 30 days and one that can still be undone', () => {
    const [reminders, autumn] = seed.batches

    expect(reminders!.fileName).toBe('reminder-wording.csv')
    expect(undoStatus(reminders!, NOW).state).toBe('available')
    expect(autumn!.fileName).toBe('autumn-offer.csv')
    expect(undoStatus(autumn!, NOW).state).toBe('expired')
  })

  it('has two instructions edited by hand after the newer batch, which an undo would skip', () => {
    const plan = planUndo(seed.batches[0]!, seed.agents)
    const skippedNames = plan.skip.map((skip) => seed.agents.find((agent) => agent.id === skip.agentId)!.name)

    expect(plan.restore).toHaveLength(363)
    expect(skippedNames).toEqual([...HAND_EDITED])
    expect(plan.skip.map((skip) => skip.reason.kind)).toEqual(['edited-by-hand', 'edited-by-hand'])
  })
})
