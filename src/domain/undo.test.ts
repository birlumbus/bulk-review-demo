import { describe, expect, it } from 'vitest'
import { applyBatch, editByHand } from './apply'
import { planRows, type PlanOptions } from './plan'
import { makeAgent, makeRows } from './testing'
import { revisionOf, wordingOf, type Agent } from './types'
import { DAY_MS, planUndo, undoBatch, undoStatus } from './undo'

const T0 = Date.UTC(2026, 0, 10, 9)
const day = (n: number) => T0 + n * DAY_MS

const ON_BOOKING = 'When a booking is confirmed'
const THREE_DAYS = 'Say a reminder will be sent three days before.'
const TWO_DAYS = 'Say a reminder will be sent two days before.'
const ONE_DAY = 'Say a reminder will be sent the day before.'
const OFFER = 'Mention 15% off membership.'

const agents = [
  makeAgent('Branch 101', 'Region 1', { Reminders: [THREE_DAYS, ON_BOOKING], 'Autumn discount': [OFFER, 'When membership is asked about'] }),
  makeAgent('Branch 102', 'Region 1', { Reminders: [THREE_DAYS, ON_BOOKING] }),
  makeAgent('Branch 201', 'Region 2', { Reminders: [THREE_DAYS, ON_BOOKING] }),
]

type Row = Parameters<typeof makeRows>[number]
const reword = (text: string, agentsCell = 'all'): Row => ({ action: 'update', instruction: 'Reminders', text, agents: agentsCell })
const addEmoji: Row = { action: 'add', instruction: 'Emoji', text: 'Don’t use emoji.', when: 'Every reply', agents: 'Region 1' }
const removeOffer: Row = { action: 'remove', instruction: 'Autumn discount', agents: 'all' }

function apply(rows: Row[], from: readonly Agent[] = agents, id = 'b1', at = T0, options?: PlanOptions) {
  return applyBatch(from, planRows(makeRows(...rows), from, options), { id, fileName: `${id}.csv`, at })
}

const text = (from: readonly Agent[], agentId: string, key: string) => {
  const agent = from.find((each) => each.id === agentId)!
  return wordingOf(agent, key)?.text ?? null
}

describe('applyBatch', () => {
  it('writes only the rows that will apply and are not excluded', () => {
    const { agents: after, batch } = apply(
      [reword(TWO_DAYS, 'Region 1'), removeOffer, { action: 'remove', instruction: 'Reminders', agents: 'Branch 2' }, reword(THREE_DAYS, 'Branch 201')],
      agents,
      'b1',
      T0,
      { excluded: new Set([3]) },
    )

    expect(text(after, 'branch-101', 'reminders')).toBe(TWO_DAYS)
    expect(text(after, 'branch-101', 'autumn discount')).toBe(OFFER)
    expect(text(after, 'branch-201', 'reminders')).toBe(THREE_DAYS)
    expect(batch.changes).toHaveLength(2)
    expect(batch.leftOut).toEqual({ problems: 0, needsInput: 1, excluded: 1, noChange: 1 })
  })

  it('records each row it applied, with how many agents it changed', () => {
    const { batch } = apply([reword(TWO_DAYS), addEmoji, removeOffer])

    expect(batch.rows.map((row) => [row.line, row.action, row.name, row.target, row.agents])).toEqual([
      [2, 'update', 'Reminders', 'All agents', 3],
      [3, 'add', 'Emoji', 'Region 1', 2],
      [4, 'remove', 'Autumn discount', 'All agents', 1],
    ])
    expect(batch.rows[0]).toMatchObject({ before: { text: THREE_DAYS }, after: { text: TWO_DAYS } })
    expect(batch.rows[2]!.risks).toEqual([{ risk: 'delete', agents: 1 }])
  })

  it('records the revision each change replaced, and leaves the old data untouched', () => {
    const { agents: after, batch } = apply([reword(TWO_DAYS, 'Region 1'), addEmoji])

    expect(batch.changes[0]).toMatchObject({ agentId: 'branch-101', key: 'reminders', before: { value: { text: THREE_DAYS }, source: { kind: 'seed' } } })
    expect(batch.changes.find((change) => change.key === 'emoji')!.before).toBeNull()
    expect(revisionOf(after[0]!, 'reminders')).toMatchObject({ source: { kind: 'batch', batchId: 'b1' }, at: T0 })
    expect(text(agents, 'branch-101', 'reminders')).toBe(THREE_DAYS)
    // An agent the batch does not touch is the same object as before.
    expect(after[2]).toBe(agents[2])
  })
})

describe('undoBatch: putting instructions back', () => {
  it('restores a reworded instruction, removes an added one and brings back a removed one', () => {
    const applied = apply([reword(TWO_DAYS), addEmoji, removeOffer])
    const { agents: undone, batch } = undoBatch(applied.agents, applied.batch, day(1))

    expect(text(undone, 'branch-101', 'reminders')).toBe(THREE_DAYS)
    expect(revisionOf(undone[0]!, 'emoji')).toBeNull()
    expect(text(undone, 'branch-101', 'autumn discount')).toBe(OFFER)
    expect(batch.undone).toMatchObject({ at: day(1), skipped: [] })
    expect(batch.undone!.restored).toHaveLength(6)
    expect(undone).toEqual(agents)
  })

  it('cannot undo the same batch twice', () => {
    const applied = apply([reword(TWO_DAYS)])
    const once = undoBatch(applied.agents, applied.batch, day(1))

    expect(() => undoBatch(once.agents, once.batch, day(2))).toThrow('already been undone')
  })
})

describe('undoBatch: the 30-day window', () => {
  const applied = apply([reword(TWO_DAYS)])

  it('is available up to and including day 30', () => {
    expect(undoStatus(applied.batch, day(0))).toEqual({ state: 'available', until: day(30) })
    expect(undoStatus(applied.batch, day(30))).toEqual({ state: 'available', until: day(30) })
  })

  it('expires after day 30', () => {
    expect(undoStatus(applied.batch, day(30) + 1)).toEqual({ state: 'expired', endedAt: day(30) })
  })

  it('refuses to undo an expired batch and changes nothing', () => {
    expect(() => undoBatch(applied.agents, applied.batch, day(31))).toThrow('30 days')
    expect(text(applied.agents, 'branch-101', 'reminders')).toBe(TWO_DAYS)
  })

  it('reports an undone batch as undone, even after the window has passed', () => {
    const { batch } = undoBatch(applied.agents, applied.batch, day(2))

    expect(undoStatus(batch, day(90))).toEqual({ state: 'undone', at: day(2) })
  })
})

describe('undoBatch: never overwriting a later edit', () => {
  it('skips an instruction that was reworded by hand after the batch, and keeps the newer wording', () => {
    const applied = apply([reword(TWO_DAYS)])
    const edited = editByHand(applied.agents, 'branch-102', 'reminders', 'Reminders', { text: ONE_DAY, when: ON_BOOKING }, day(3))
    const { agents: undone, batch } = undoBatch(edited, applied.batch, day(5))

    expect(text(undone, 'branch-102', 'reminders')).toBe(ONE_DAY)
    expect(batch.undone!.skipped).toEqual([
      {
        line: 2,
        agentId: 'branch-102',
        key: 'reminders',
        name: 'Reminders',
        reason: { kind: 'edited-by-hand', at: day(3) },
        kept: { text: ONE_DAY, when: ON_BOOKING },
      },
    ])
  })

  it('still restores the rest of the batch when one instruction is skipped', () => {
    const applied = apply([reword(TWO_DAYS)])
    const edited = editByHand(applied.agents, 'branch-102', 'reminders', 'Reminders', { text: ONE_DAY, when: ON_BOOKING }, day(3))
    const { agents: undone, batch } = undoBatch(edited, applied.batch, day(5))

    expect(text(undone, 'branch-101', 'reminders')).toBe(THREE_DAYS)
    expect(text(undone, 'branch-201', 'reminders')).toBe(THREE_DAYS)
    expect(batch.undone!.restored).toEqual([
      { agentId: 'branch-101', key: 'reminders' },
      { agentId: 'branch-201', key: 'reminders' },
    ])
  })

  it('skips an instruction that a person removed after the batch added it', () => {
    const applied = apply([addEmoji])
    const edited = editByHand(applied.agents, 'branch-101', 'emoji', 'Emoji', null, day(1))
    const { agents: undone, batch } = undoBatch(edited, applied.batch, day(2))

    expect(text(undone, 'branch-101', 'emoji')).toBeNull()
    expect(batch.undone!.skipped).toMatchObject([{ agentId: 'branch-101', reason: { kind: 'edited-by-hand' }, kept: null }])
  })

  it('skips an instruction that a person wrote again after the batch removed it', () => {
    const applied = apply([removeOffer])
    const edited = editByHand(applied.agents, 'branch-101', 'autumn discount', 'Autumn discount', { text: 'Mention 10% off.', when: 'When membership is asked about' }, day(1))
    const { agents: undone } = undoBatch(edited, applied.batch, day(2))

    expect(text(undone, 'branch-101', 'autumn discount')).toBe('Mention 10% off.')
  })

  it('skips an instruction that a later batch changed, and names that batch', () => {
    const first = apply([reword(TWO_DAYS)])
    const second = apply([reword(ONE_DAY, 'Branch 201')], first.agents, 'b2', day(4))
    const { agents: undone, batch } = undoBatch(second.agents, first.batch, day(6))

    expect(text(undone, 'branch-201', 'reminders')).toBe(ONE_DAY)
    expect(text(undone, 'branch-101', 'reminders')).toBe(THREE_DAYS)
    expect(batch.undone!.skipped).toMatchObject([{ agentId: 'branch-201', reason: { kind: 'changed-by-batch', batchId: 'b2', at: day(4) } }])
  })

  it('does not count a later batch that asks for the same wording, because that batch writes nothing', () => {
    const first = apply([reword(TWO_DAYS)])
    const second = apply([reword(TWO_DAYS)], first.agents, 'b2', day(4))

    expect(second.batch.changes).toEqual([])
    expect(planUndo(first.batch, second.agents).skip).toEqual([])
  })

  it('counts an edit as later even when it puts back the wording the batch replaced', () => {
    const applied = apply([reword(TWO_DAYS)])
    const edited = editByHand(applied.agents, 'branch-102', 'reminders', 'Reminders', { text: THREE_DAYS, when: ON_BOOKING }, day(3))

    expect(planUndo(applied.batch, edited).skip).toMatchObject([{ agentId: 'branch-102', reason: { kind: 'edited-by-hand' } }])
  })

  it('previews an undo without changing anything', () => {
    const applied = apply([reword(TWO_DAYS)])
    const edited = editByHand(applied.agents, 'branch-102', 'reminders', 'Reminders', { text: ONE_DAY, when: ON_BOOKING }, day(3))
    const before = JSON.stringify([edited, applied.batch])
    const preview = planUndo(applied.batch, edited)

    expect(preview.restore.map((change) => change.agentId)).toEqual(['branch-101', 'branch-201'])
    expect(preview.skip.map((skip) => skip.agentId)).toEqual(['branch-102'])
    expect(JSON.stringify([edited, applied.batch])).toBe(before)
  })
})

describe('undoBatch: more than one batch', () => {
  const first = apply([reword(TWO_DAYS)])
  const second = apply([reword(ONE_DAY)], first.agents, 'b2', day(4))

  it('undoes the later batch first and then the earlier one, back to the original wording', () => {
    const afterSecond = undoBatch(second.agents, second.batch, day(5))
    expect(text(afterSecond.agents, 'branch-101', 'reminders')).toBe(TWO_DAYS)

    // Undoing the later batch put back the earlier batch's own record, so the earlier one can still be undone.
    const afterFirst = undoBatch(afterSecond.agents, first.batch, day(6))
    expect(text(afterFirst.agents, 'branch-101', 'reminders')).toBe(THREE_DAYS)
    expect(afterFirst.batch.undone!.skipped).toEqual([])
  })

  it('leaves the later batch in place when the earlier one is undone first', () => {
    const { agents: undone, batch } = undoBatch(second.agents, first.batch, day(5))

    expect(text(undone, 'branch-101', 'reminders')).toBe(ONE_DAY)
    expect(batch.undone!.restored).toEqual([])
    expect(batch.undone!.skipped).toHaveLength(3)
  })
})
