import { describe, expect, it } from 'vitest'
import { fleetLoad, planRows, projectLoads, summarize, type PlanOptions } from './plan'
import { makeAgent, makeLoadedAgent, makeRows } from './testing'
import { EVERY_REPLY } from './types'

const ON_ROUTE = 'When asked how to get there'
const ADVICE = 'Never promise a refund.'
const PARKING = 'Say that parking is free for customers.'

// Each agent has one instruction on every reply. Branch 201 has its own wording
// for refund requests, Branch 301 its own for parking, and Branch 102 has no parking instruction.
const agents = [
  makeAgent('Branch 101', 'Region 1', { 'Refund requests': ADVICE, Parking: [PARKING, ON_ROUTE] }),
  makeAgent('Branch 102', 'Region 1', { 'Refund requests': ADVICE }),
  makeAgent('Branch 201', 'Region 2', { 'Refund requests': 'Ask the customer to call the branch.', Parking: [PARKING, ON_ROUTE] }),
  makeAgent('Branch 301', 'Region 3', { 'Refund requests': ADVICE, Parking: ['Say there is no parking.', ON_ROUTE] }),
]

type Row = Parameters<typeof makeRows>[number]
const plan = (rows: Row[], options?: PlanOptions) => planRows(makeRows(...rows), agents, options)
const one = (row: Row, options?: PlanOptions) => plan([row], options)[0]!

describe('planRows: the four groups', () => {
  it('files a row that rewords an instruction under "will apply", with the usual old and new wording', () => {
    const row = one({ action: 'update', instruction: 'Parking', text: 'Say that parking is free for two hours.', agents: 'all' })

    expect(row.outcome).toBe('will-apply')
    expect(row).toMatchObject({ action: 'update', name: 'Parking', target: 'All agents' })
    expect(row.counts).toMatchObject({ change: 3, absent: 1 })
    expect(row.before).toEqual({ text: PARKING, when: ON_ROUTE })
    expect(row.after).toEqual({ text: 'Say that parking is free for two hours.', when: ON_ROUTE })
  })

  it('adds an instruction only to the agents that lack it', () => {
    const row = one({ action: 'add', instruction: 'Parking', text: PARKING, when: ON_ROUTE, agents: 'Region 1' })

    expect(row.outcome).toBe('will-apply')
    expect(row.counts).toMatchObject({ change: 1, same: 1 })
    expect(row.effects.find((effect) => effect.kind === 'change')).toMatchObject({ agentId: 'branch-102', before: null })
  })

  it('treats wording that differs only in spacing, letter case of "when" or the kind of apostrophe as the same', () => {
    const emoji = [makeAgent('Branch 101', 'Region 1', { Emoji: 'Don’t use emoji.' })]
    const [row] = planRows(makeRows({ action: 'add', instruction: 'emoji', text: " Don't  use emoji. ", when: 'every reply', agents: 'all' }), emoji)

    expect(row).toMatchObject({ outcome: 'no-change', message: 'Nothing to change: 1 already matches.' })
  })

  it('files a removal that finds nothing to remove under "no change"', () => {
    expect(one({ action: 'remove', instruction: 'Parking', agents: 'Branch 102' })).toMatchObject({
      outcome: 'no-change',
      message: 'Nothing to change: 1 doesn’t have it.',
    })
  })

  it('files rows it cannot use under "problems", each with the reason', () => {
    const rows = plan([
      { action: 'replace', instruction: 'Parking', text: 'x', agents: 'all' },
      { instruction: 'Parking', text: 'x', agents: 'all' },
      { action: 'update', text: 'x', agents: 'all' },
      { action: 'update', instruction: 'Membership', text: 'x', agents: 'all' },
      { action: 'remove', instruction: 'Membership', agents: 'all' },
      { action: 'update', instruction: 'Parking', text: 'x' },
      { action: 'update', instruction: 'Parking', text: 'x', agents: 'Region 7' },
      { action: 'update', instruction: 'Parking', agents: 'all' },
    ])

    expect(rows.map((row) => row.outcome)).toEqual(Array(8).fill('problem'))
    expect(rows.map((row) => row.message)).toEqual([
      '“replace” is not an action. Use add, update or remove.',
      'The row has no action. Use add, update or remove.',
      'The row doesn’t name an instruction.',
      'No agent has an instruction called “Membership”.',
      'No agent has an instruction called “Membership”.',
      'The row doesn’t say which agents it is for.',
      'No region or agent is called “Region 7”.',
      'An update needs new wording, a new “when”, or both. This row has neither.',
    ])
  })

  it('finds actions, instructions, regions and agents in any letter case', () => {
    const row = one({ action: 'UPDATE', instruction: 'refund-requests', text: 'Never promise one.', agents: 'region 1; BRANCH 301' })

    expect(row).toMatchObject({ outcome: 'will-apply', name: 'Refund requests', target: 'Region 1 and Branch 301' })
    expect(row.effects.map((effect) => effect.agentId)).toEqual(['branch-101', 'branch-102', 'branch-301'])
  })

  it('accepts "delete" for remove and "change" for update', () => {
    expect(one({ action: 'delete', instruction: 'Parking', agents: 'all' }).action).toBe('remove')
    expect(one({ action: 'change', instruction: 'Parking', text: 'x', agents: 'all' }).action).toBe('update')
  })
})

describe('planRows: which agents a row is for', () => {
  it('reads "all", a region, and several entries separated by semicolons, counting an agent once', () => {
    const add = (agentsCell: string) => one({ action: 'add', instruction: 'Emoji', text: 'Don’t use emoji.', when: EVERY_REPLY, agents: agentsCell })

    expect(add('all').effects).toHaveLength(4)
    expect(add('Region 2').effects.map((effect) => effect.agentId)).toEqual(['branch-201'])
    expect(add('Region 1; Branch 101; Branch 301').effects.map((effect) => effect.agentId)).toEqual(['branch-101', 'branch-102', 'branch-301'])
    expect(add('Region 1; all')).toMatchObject({ target: 'All agents' })
  })

  it('asks which is meant when an entry is part of more than one name', () => {
    const row = one({ action: 'remove', instruction: 'Parking', agents: 'Region' })

    expect(row.outcome).toBe('needs-input')
    expect(row.message).toBe('“Region” could mean Region 1, Region 2 or Region 3.')
    expect(row.need).toEqual({
      kind: 'agents',
      entry: 'Region',
      candidates: [
        { id: 'region:Region 1', label: 'Region 1', detail: '2 agents' },
        { id: 'region:Region 2', label: 'Region 2', detail: '1 agent' },
        { id: 'region:Region 3', label: 'Region 3', detail: '1 agent' },
      ],
    })
  })

  it('does not guess from part of a name, even when only one name fits', () => {
    const row = one({ action: 'remove', instruction: 'Parking', agents: 'Branch 2' })

    expect(row.outcome).toBe('needs-input')
    expect(row.message).toBe('“Branch 2” is only part of a name. Did the file mean Branch 201?')
    expect(row.need).toMatchObject({ kind: 'agents', candidates: [{ id: 'agent:branch-201', label: 'Branch 201', detail: 'Region 2' }] })
  })

  it('applies the row to the choice the person makes', () => {
    const row = one({ action: 'remove', instruction: 'Parking', agents: 'Region' }, { fixes: { 2: { targets: { region: 'region:Region 3' } } } })

    expect(row).toMatchObject({ outcome: 'will-apply', fixed: true, target: 'Region 3' })
    expect(row.effects.map((effect) => effect.agentId)).toEqual(['branch-301'])
  })

  it('calls an entry that is part of too many names a problem instead of listing them all', () => {
    const eight = Array.from({ length: 8 }, (_, index) => makeAgent(`Branch 40${index + 1}`, 'Region 4', { Tone: 'Be plain.' }))
    const [row] = planRows(makeRows({ action: 'remove', instruction: 'Tone', agents: 'Branch 40' }), eight)

    expect(row).toMatchObject({ outcome: 'problem', message: '“Branch 40” is part of 8 names. Give each region or agent by its full name.' })
  })
})

describe('planRows: rows that need input', () => {
  const emoji = { action: 'add', instruction: 'Emoji', agents: 'all' }

  it('asks for whichever part of a new instruction the file leaves out', () => {
    expect(one({ ...emoji, when: EVERY_REPLY })).toMatchObject({
      outcome: 'needs-input',
      message: 'The file gives no wording for this instruction.',
      need: { kind: 'wording', text: true, when: false },
    })
    expect(one({ ...emoji, text: 'Don’t use emoji.' })).toMatchObject({
      message: 'The file doesn’t say when this instruction applies.',
      need: { kind: 'wording', text: false, when: true },
    })
    expect(one(emoji)).toMatchObject({
      message: 'The file gives no wording for this instruction and doesn’t say when it applies.',
      need: { kind: 'wording', text: true, when: true },
    })
  })

  it('asks again when the wording in the file is too long, and says why', () => {
    expect(one({ ...emoji, text: 'x'.repeat(401), when: EVERY_REPLY })).toMatchObject({
      outcome: 'needs-input',
      message: 'The wording can be up to 400 characters. This is 401.',
      need: { kind: 'wording', text: true, when: false },
    })
  })

  it('applies the row once the person supplies the wording', () => {
    const row = one({ ...emoji, when: 'always' }, { fixes: { 2: { text: 'Don’t use emoji.' } } })

    expect(row).toMatchObject({ outcome: 'will-apply', fixed: true, after: { text: 'Don’t use emoji.', when: EVERY_REPLY } })
    expect(row.counts.change).toBe(4)
  })

  it('keeps asking when the wording the person supplies is still too long', () => {
    expect(one({ ...emoji, when: EVERY_REPLY }, { fixes: { 2: { text: 'x'.repeat(500) } } })).toMatchObject({
      outcome: 'needs-input',
      message: 'The wording can be up to 400 characters. This is 500.',
    })
  })

  const reword = { action: 'update', instruction: 'Refund requests', text: 'Never promise one.', replaces: ADVICE, agents: 'all' }
  const ownWording = 'Ask the customer to call the branch.\nEvery reply'

  it('asks before an update overwrites wording the file did not expect', () => {
    const row = one(reword)

    expect(row.outcome).toBe('needs-input')
    expect(row.message).toBe('1 agent has other wording than the file expected.')
    expect(row.counts).toMatchObject({ change: 3, ask: 1 })
    expect(row.need).toEqual({
      kind: 'differs',
      variants: [{ id: ownWording, wording: { text: 'Ask the customer to call the branch.', when: EVERY_REPLY }, agentIds: ['branch-201'], answer: undefined }],
    })
  })

  it('replaces or keeps that wording as the person says', () => {
    const replaced = one(reword, { fixes: { 2: { variants: { [ownWording]: 'replace' } } } })
    const kept = one(reword, { fixes: { 2: { variants: { [ownWording]: 'keep' } } } })

    expect(replaced).toMatchObject({ outcome: 'will-apply', counts: { change: 4, kept: 0 } })
    expect(kept).toMatchObject({ outcome: 'will-apply', counts: { change: 3, kept: 1 } })
    expect(kept.effects.find((effect) => effect.agentId === 'branch-201')).toMatchObject({ kind: 'kept', after: { text: 'Ask the customer to call the branch.' } })
  })

  it('has nothing to change when the person keeps every agent’s own wording', () => {
    expect(one({ ...reword, agents: 'Branch 201' }, { fixes: { 2: { variants: { [ownWording]: 'keep' } } } })).toMatchObject({
      outcome: 'no-change',
      message: 'Nothing to change: 1 kept as it is.',
    })
  })

  it('overwrites whatever is there when the file names no wording to replace', () => {
    expect(one({ ...reword, replaces: '' })).toMatchObject({ outcome: 'will-apply', counts: { change: 4, ask: 0 } })
  })

  it('does not ask about an agent that already has the new wording', () => {
    const row = one({ ...reword, text: 'Ask the customer to call the branch.' })

    expect(row).toMatchObject({ outcome: 'will-apply', counts: { change: 3, same: 1, ask: 0 } })
  })

  it('asks before an add overwrites an instruction of the same name', () => {
    const row = one({ action: 'add', instruction: 'Parking', text: PARKING, when: ON_ROUTE, agents: 'all' })

    expect(row.outcome).toBe('needs-input')
    expect(row.message).toBe('1 agent already has an instruction called “Parking”, worded differently.')
    expect(row.counts).toMatchObject({ change: 1, same: 2, ask: 1 })
  })

  it('changes only "when" and keeps each agent’s own wording, if the update gives no wording', () => {
    const row = one({ action: 'update', instruction: 'Parking', when: EVERY_REPLY, agents: 'all' })

    expect(row.outcome).toBe('will-apply')
    expect(row.effects.filter((effect) => effect.kind === 'change').map((effect) => effect.after)).toEqual([
      { text: PARKING, when: EVERY_REPLY },
      { text: PARKING, when: EVERY_REPLY },
      { text: 'Say there is no parking.', when: EVERY_REPLY },
    ])
  })

  const twoHours = { action: 'update', instruction: 'Parking', text: 'Say that parking is free for two hours.', agents: 'Region 1' }
  const noParking = { action: 'update', instruction: 'Parking', text: 'Say there is no parking.', agents: 'all' }

  it('asks which row to use when two rows save different wording on the same agent', () => {
    const [first, second] = plan([twoHours, noParking])

    expect(first).toMatchObject({
      outcome: 'needs-input',
      need: { kind: 'conflict', otherLines: [3], agents: 1 },
      message: 'Row 3 gives the same agent different wording for this instruction.',
    })
    expect(second).toMatchObject({ outcome: 'needs-input', need: { kind: 'conflict', otherLines: [2], agents: 1 } })
  })

  it('settles a conflict when the other row is excluded', () => {
    const [first, second] = plan([twoHours, noParking], { excluded: new Set([3]) })

    expect(first!.outcome).toBe('will-apply')
    expect(first!.need).toBeUndefined()
    expect(second).toMatchObject({ excluded: true })
  })

  it('treats an update and a removal of the same instruction as a conflict', () => {
    const rows = plan([twoHours, { action: 'remove', instruction: 'Parking', agents: 'Branch 101' }])

    expect(rows.map((row) => row.outcome)).toEqual(['needs-input', 'needs-input'])
  })

  it('applies the first of several identical rows and files the repeats under "no change"', () => {
    const rows = plan([twoHours, twoHours, twoHours])

    expect(rows.map((row) => row.outcome)).toEqual(['will-apply', 'no-change', 'no-change'])
    expect(rows[2]!.message).toBe('Repeats row 2.')
  })

  it('counts only the overlap as a repeat when a later row is for more agents', () => {
    const add = { action: 'add', instruction: 'Emoji', text: 'Don’t use emoji.', when: EVERY_REPLY }
    const [north, all] = plan([
      { ...add, agents: 'Region 1' },
      { ...add, agents: 'all' },
    ])

    expect(north).toMatchObject({ outcome: 'will-apply', counts: { change: 2 } })
    expect(all).toMatchObject({ outcome: 'will-apply', counts: { change: 2, same: 2 } })
  })
})

describe('planRows: excluding rows', () => {
  const remove = { action: 'remove', instruction: 'Parking', agents: 'all' }

  it('keeps an excluded row in its group but does not count or apply it', () => {
    const rows = plan([remove], { excluded: new Set([2]) })
    const summary = summarize(rows)

    expect(rows[0]).toMatchObject({ outcome: 'will-apply', excluded: true })
    expect(summary.counts['will-apply']).toBe(0)
    expect(summary.excluded).toBe(1)
    expect(summary.rows).toEqual([])
    expect(summary.changes).toBe(0)
  })

  it('lets a row that needs input be excluded instead of answered', () => {
    const rows = plan([{ ...remove, agents: 'Region' }], { excluded: new Set([2]) })

    expect(rows[0]).toMatchObject({ outcome: 'needs-input', excluded: true })
    expect(summarize(rows).counts['needs-input']).toBe(0)
  })

  it('does not mark a problem row as excluded, because it is already left out', () => {
    const rows = plan([{ ...remove, agents: 'Region 7' }], { excluded: new Set([2]) })

    expect(rows[0]).toMatchObject({ outcome: 'problem', excluded: false })
    expect(summarize(rows)).toMatchObject({ excluded: 0, counts: { problem: 1 } })
  })
})

describe('planRows: flags', () => {
  const emoji = { action: 'add', instruction: 'Emoji', text: 'Don’t use emoji.', when: EVERY_REPLY, agents: 'all' }
  const links = { action: 'add', instruction: 'Links', text: 'Only send links to the branch’s own website.', when: EVERY_REPLY, agents: 'all' }
  // One agent under the limit of 17 by two, one by one, and one already at it.
  const fleet = [makeLoadedAgent('Branch 101', 'Region 1', 15), makeLoadedAgent('Branch 102', 'Region 1', 16), makeLoadedAgent('Branch 103', 'Region 1', 17)]
  const fleetPlan = (rows: Row[], options?: PlanOptions) => planRows(makeRows(...rows), fleet, options)

  it('flags a removal, with the number of agents that lose the instruction', () => {
    expect(one({ action: 'remove', instruction: 'Parking', agents: 'all' }).risks).toEqual([{ risk: 'delete', agents: 3 }])
  })

  it('flags an instruction that starts applying on every reply, whether it is new or was conditional', () => {
    expect(one(emoji).risks).toEqual([{ risk: 'every-reply', agents: 4 }])
    expect(one({ action: 'update', instruction: 'Parking', when: 'Every reply', agents: 'all' }).risks).toEqual([{ risk: 'every-reply', agents: 3 }])
  })

  it('does not flag rewording an instruction that already applies on every reply', () => {
    expect(one({ action: 'update', instruction: 'Refund requests', text: 'Never promise one.', agents: 'all' }).risks).toEqual([])
  })

  it('flags the agents a row takes to the limit, and not the ones already there', () => {
    expect(fleetPlan([emoji])[0]!.risks).toEqual([
      { risk: 'every-reply', agents: 3 },
      { risk: 'too-many', agents: 1 },
    ])
  })

  it('counts the batch as a whole: two rows that each add one take an agent two under the limit to it', () => {
    const rows = fleetPlan([emoji, links])

    expect(rows.map((row) => row.risks.find((flag) => flag.risk === 'too-many'))).toEqual([
      { risk: 'too-many', agents: 2 },
      { risk: 'too-many', agents: 2 },
    ])
  })

  it('leaves an excluded row out of the count', () => {
    const rows = fleetPlan([emoji, links], { excluded: new Set([3]) })

    expect(rows[0]!.risks).toContainEqual({ risk: 'too-many', agents: 1 })
    expect(rows[1]!.risks).toEqual([])
  })

  it('counts what the batch removes as well as what it adds', () => {
    const rows = fleetPlan([emoji, { action: 'remove', instruction: 'Rule 1', agents: 'all' }])

    expect(rows[0]!.risks).toEqual([{ risk: 'every-reply', agents: 3 }])
  })

  it('flags nothing on a row that will not be applied', () => {
    expect(one({ action: 'remove', instruction: 'Parking', agents: 'Region' }).risks).toEqual([])
    expect(one({ action: 'remove', instruction: 'Parking', agents: 'Branch 102' }).risks).toEqual([])
  })

  it('projects each agent’s every-reply count and how many agents are at the limit', () => {
    const loads = projectLoads(fleet, fleetPlan([emoji]))

    expect(loads.get('branch-102')).toEqual({ now: 16, after: 17 })
    expect(fleetLoad(loads)).toEqual({ now: 1, after: 2, pushed: 1 })
  })
})

describe('planRows: the plan as a whole', () => {
  const rows = [
    { action: 'update', instruction: 'Refund requests', text: 'Never promise one.', agents: 'Region 1' },
    { action: 'remove', instruction: 'Parking', agents: 'Branch 101; Branch 201' },
    { action: 'remove', instruction: 'Parking', agents: 'Region' },
    { action: 'remove', instruction: 'Parking', agents: 'Branch 102' },
    { action: 'remove', instruction: 'Membership', agents: 'all' },
  ]

  it('puts every row in exactly one group and keeps file order', () => {
    const planned = plan(rows)

    expect(planned.map((row) => row.line)).toEqual([2, 3, 4, 5, 6])
    expect(planned.map((row) => row.outcome)).toEqual(['will-apply', 'will-apply', 'needs-input', 'no-change', 'problem'])
  })

  it('summarises rows, instruction changes, agents touched and flagged rows', () => {
    const summary = summarize(plan(rows))

    expect(summary.counts).toEqual({ problem: 1, 'needs-input': 1, 'will-apply': 2, 'no-change': 1 })
    expect(summary.rows.map((row) => row.line)).toEqual([2, 3])
    expect(summary).toMatchObject({ changes: 4, agentsTouched: 3, flagged: 1, excluded: 0 })
  })

  it('changes neither the rows nor the agent data', () => {
    const fileRows = makeRows(...rows)
    const before = JSON.stringify([fileRows, agents])

    planRows(fileRows, agents, { fixes: { 4: { targets: { region: 'region:Region 3' } } }, excluded: new Set([2]) })

    expect(JSON.stringify([fileRows, agents])).toBe(before)
  })
})
