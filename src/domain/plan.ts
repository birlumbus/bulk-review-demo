import type { FileRow } from './csv'
import { count, listOf } from './format'
import { checkName, checkText, checkWhen, instructionKey, looseKey, tidy } from './instructions'
import { EVERY_REPLY, TOO_MANY, loadOf, sameWording, wordingOf, type Agent, type Wording } from './types'

/**
 * Planning: working out what each row of a change file would do, before
 * anything is saved. One row is one change to one instruction on many agents.
 *
 * The rule throughout is not to guess. A row that can't be used is a problem.
 * A row that is understood but leaves something open (which agents it means,
 * what the wording is, what to do with agents whose wording isn't the one the
 * file expected) needs input from the person.
 */

export const OUTCOMES = ['problem', 'needs-input', 'will-apply', 'no-change'] as const
export type Outcome = (typeof OUTCOMES)[number]

export const ACTIONS = ['add', 'update', 'remove'] as const
export type Action = (typeof ACTIONS)[number]

const ACTION_WORDS: Record<string, Action> = {
  add: 'add',
  update: 'update',
  change: 'update',
  edit: 'update',
  remove: 'remove',
  delete: 'remove',
}

/**
 * - delete: the row removes an instruction.
 * - every-reply: the row makes an instruction apply on every reply where it didn't before.
 * - too-many: with the rest of the batch, the row takes agents to the limit for every-reply instructions.
 */
export type Risk = 'delete' | 'every-reply' | 'too-many'

export interface RowRisk {
  risk: Risk
  /** How many agents it is true for. */
  agents: number
}

/**
 * What a row does to one agent.
 * - change: the instruction is added, reworded or removed.
 * - ask: the agent's wording is not the one the file expected, and the person hasn't said what to do.
 * - kept: the person chose to leave the agent's own wording.
 * - same: the agent already has what the row asks for.
 * - absent: the agent doesn't have the instruction, so there is nothing to update or remove.
 */
export type EffectKind = 'change' | 'ask' | 'kept' | 'same' | 'absent'

export interface Effect {
  agentId: string
  kind: EffectKind
  before: Wording | null
  /** What is saved, or for "ask", what replacing would save. */
  after: Wording | null
}

export type EffectCounts = Record<EffectKind, number>

/** One meaning an ambiguous agents entry could have. */
export interface Candidate {
  id: string
  label: string
  detail: string
}

/** A wording some agents have that the file didn't expect, and what the person said to do with it. */
export interface Variant {
  id: string
  wording: Wording
  agentIds: string[]
  answer?: 'replace' | 'keep'
}

export type Need =
  /** The row adds an instruction but leaves out its wording, when it applies, or both. */
  | { kind: 'wording'; text: boolean; when: boolean }
  /** An agents entry is only part of a region's or an agent's name. */
  | { kind: 'agents'; entry: string; candidates: Candidate[] }
  /** Some agents have other wording than the file expected. */
  | { kind: 'differs'; variants: Variant[] }
  /** Other rows save different wording for the same instruction on some of the same agents. */
  | { kind: 'conflict'; otherLines: number[]; agents: number }

/** Answers from the person. Each part answers one kind of question. */
export interface Fix {
  /** The chosen candidate for an ambiguous agents entry, keyed by the entry in loose form. */
  targets?: Readonly<Record<string, string>>
  text?: string
  when?: string
  /** Replace or keep, for each wording the file didn't expect. Keyed by the variant's id. */
  variants?: Readonly<Record<string, 'replace' | 'keep'>>
}

export interface PlannedRow {
  line: number
  raw: FileRow
  outcome: Outcome
  /** The person set this row aside. It keeps its group but is never applied. */
  excluded: boolean
  /** The person answered a question on this row. */
  fixed: boolean
  message: string
  action?: Action
  /** The instruction the row is about: the key it is saved under and the name people see. */
  key?: string
  name?: string
  /** Who the row is for, as short text: "All agents", "Region 1 and Region 3". */
  target?: string
  need?: Need
  /** One per agent the row is for. Empty until the row's agents and wording are known. */
  effects: Effect[]
  counts: EffectCounts
  /** The usual wording before and after, for showing the change once instead of per agent. */
  before: Wording | null
  after: Wording | null
  /** Every wording the file didn't expect, answered or not. */
  variants: Variant[]
  risks: RowRisk[]
}

/** Answers by row number. */
export type Fixes = Readonly<Record<number, Fix>>

export interface PlanOptions {
  fixes?: Fixes
  excluded?: ReadonlySet<number>
}

const MAX_CANDIDATES = 6
const ALL_WORDS = ['all', 'all agents', 'every agent', 'everyone']

interface Directory {
  agents: readonly Agent[]
  byId: Map<string, Agent>
  byName: Map<string, Agent>
  /** Loose region name to the region's name and its agents, in the order regions first appear. */
  regions: Map<string, { name: string; ids: string[] }>
  /** The name of every instruction at least one agent has, by key. */
  names: Map<string, string>
}

function directoryOf(agents: readonly Agent[]): Directory {
  const dir: Directory = { agents, byId: new Map(), byName: new Map(), regions: new Map(), names: new Map() }
  for (const agent of agents) {
    dir.byId.set(agent.id, agent)
    dir.byName.set(looseKey(agent.name), agent)
    const region = dir.regions.get(looseKey(agent.region))
    if (region) region.ids.push(agent.id)
    else dir.regions.set(looseKey(agent.region), { name: agent.region, ids: [agent.id] })
    for (const key in agent.instructions) {
      const revision = agent.instructions[key]
      if (revision?.value && !dir.names.has(key)) dir.names.set(key, revision.name)
    }
  }
  return dir
}

type Targets =
  | { kind: 'ok'; ids: Set<string>; label: string }
  | { kind: 'problem'; message: string }
  | { kind: 'ask'; entry: string; candidates: Candidate[] }

const regionId = (name: string) => `region:${name}`
const agentId = (id: string) => `agent:${id}`

/** Works out which agents an agents cell means. An entry that is only part of a name is a question, never a silent match. */
function resolveAgents(cell: string, dir: Directory, chosen: Fix['targets']): Targets {
  const entries = cell
    .split(';')
    .map((entry) => tidy(entry))
    .filter((entry) => entry !== '')
  if (entries.length === 0) return { kind: 'problem', message: 'The row doesn’t say which agents it is for.' }

  const ids = new Set<string>()
  const labels: string[] = []
  let all = false
  let ask: Targets | null = null

  const take = (id: string): boolean => {
    if (id.startsWith('region:')) {
      const region = dir.regions.get(looseKey(id.slice('region:'.length)))
      if (!region) return false
      region.ids.forEach((each) => ids.add(each))
      labels.push(region.name)
      return true
    }
    const agent = dir.byId.get(id.slice('agent:'.length))
    if (!agent) return false
    ids.add(agent.id)
    labels.push(agent.name)
    return true
  }

  for (const entry of entries) {
    const loose = looseKey(entry)
    if (ALL_WORDS.includes(loose)) {
      all = true
      continue
    }
    const region = dir.regions.get(loose)
    if (region) {
      take(regionId(region.name))
      continue
    }
    const agent = dir.byName.get(loose)
    if (agent) {
      take(agentId(agent.id))
      continue
    }
    const answer = chosen?.[loose]
    if (answer && take(answer)) continue

    const candidates: Candidate[] = []
    for (const [looseName, each] of dir.regions) {
      if (looseName.includes(loose)) {
        candidates.push({ id: regionId(each.name), label: each.name, detail: count(each.ids.length, 'agent') })
      }
    }
    for (const each of dir.agents) {
      if (looseKey(each.name).includes(loose)) {
        candidates.push({ id: agentId(each.id), label: each.name, detail: each.region })
      }
    }
    if (candidates.length === 0) return { kind: 'problem', message: `No region or agent is called “${entry}”.` }
    if (candidates.length > MAX_CANDIDATES) {
      return {
        kind: 'problem',
        message: `“${entry}” is part of ${candidates.length} names. Give each region or agent by its full name.`,
      }
    }
    ask ??= { kind: 'ask', entry, candidates }
  }

  if (ask) return ask
  if (all) return { kind: 'ok', ids: new Set(dir.agents.map((agent) => agent.id)), label: 'All agents' }
  const label = labels.length <= 3 ? listOf(labels) : `${labels.slice(0, 2).join(', ')} and ${labels.length - 2} more`
  return { kind: 'ok', ids, label }
}

const NO_COUNTS: EffectCounts = { change: 0, ask: 0, kept: 0, same: 0, absent: 0 }

function countEffects(effects: readonly Effect[]): EffectCounts {
  const counts = { ...NO_COUNTS }
  for (const effect of effects) counts[effect.kind]++
  return counts
}

const variantId = (wording: Wording) => `${wording.text}\n${wording.when}`

/** The most common wording in a list, so a row can show its change once. */
function usual(wordings: (Wording | null)[]): Wording | null {
  const tally = new Map<string, { wording: Wording; n: number }>()
  let best: { wording: Wording; n: number } | null = null
  for (const wording of wordings) {
    if (!wording) continue
    const id = variantId(wording)
    const entry = tally.get(id) ?? { wording, n: 0 }
    entry.n++
    tally.set(id, entry)
    if (!best || entry.n > best.n) best = entry
  }
  return best?.wording ?? null
}

/** The agents a row is for and leaves as they are, as text: "12 already match and 3 don't have it". */
export function untouchedText(counts: EffectCounts): string {
  const parts = [
    counts.same > 0 && `${counts.same} already ${counts.same === 1 ? 'matches' : 'match'}`,
    counts.absent > 0 && `${counts.absent} ${counts.absent === 1 ? 'doesn’t' : 'don’t'} have it`,
    counts.kept > 0 && `${counts.kept} kept as ${counts.kept === 1 ? 'it is' : 'they are'}`,
  ].filter((part): part is string => Boolean(part))
  return listOf(parts)
}

function planRow(raw: FileRow, dir: Directory, fix: Fix | undefined, excluded: boolean): PlannedRow {
  const base: PlannedRow = {
    line: raw.line,
    raw,
    outcome: 'problem',
    excluded,
    fixed: fix !== undefined,
    message: '',
    effects: [],
    counts: { ...NO_COUNTS },
    before: null,
    after: null,
    variants: [],
    risks: [],
  }
  const problem = (message: string): PlannedRow => ({ ...base, message })

  const action = ACTION_WORDS[looseKey(raw.action)]
  if (!action) {
    return problem(
      raw.action === ''
        ? 'The row has no action. Use add, update or remove.'
        : `“${raw.action}” is not an action. Use add, update or remove.`,
    )
  }

  const named = checkName(raw.instruction)
  if (!named.ok) return problem(raw.instruction === '' ? 'The row doesn’t name an instruction.' : named.message)
  const key = instructionKey(named.value)
  const known = dir.names.get(key)
  const name = known ?? named.value
  if (action !== 'add' && !known) {
    return { ...problem(`No agent has an instruction called “${named.value}”.`), action }
  }

  const givenText = fix?.text ?? raw.text
  const givenWhen = fix?.when ?? raw.when
  const text = action === 'remove' || givenText.trim() === '' ? null : checkText(givenText)
  const when = action === 'remove' || givenWhen.trim() === '' ? null : checkWhen(givenWhen)
  const row: PlannedRow = { ...base, action, key, name }
  if (action === 'update' && !text && !when) {
    return { ...row, message: 'An update needs new wording, a new “when”, or both. This row has neither.' }
  }

  const newText = text?.ok ? text.value : null
  const newWhen = when?.ok ? when.value : null
  if (action === 'add' && newText && newWhen) row.after = { text: newText, when: newWhen }

  const targets = resolveAgents(raw.agents, dir, fix?.targets)
  if (targets.kind === 'problem') return { ...row, message: targets.message }
  if (targets.kind === 'ask') {
    const { entry, candidates } = targets
    const labels = candidates.map((candidate) => candidate.label)
    return {
      ...row,
      outcome: 'needs-input',
      message:
        labels.length === 1
          ? `“${entry}” is only part of a name. Did the file mean ${labels[0]}?`
          : `“${entry}” could mean ${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}.`,
      need: { kind: 'agents', entry, candidates },
    }
  }
  row.target = targets.label

  // An add needs both parts of the instruction. A part that is given but can't be saved is asked for again.
  const missingText = action === 'add' ? !newText : text !== null && !text.ok
  const missingWhen = action === 'add' ? !newWhen : when !== null && !when.ok
  if (missingText || missingWhen) {
    const refused = [text, when].find((check) => check !== null && !check.ok)
    let message = 'The file gives no wording for this instruction and doesn’t say when it applies.'
    if (refused && !refused.ok) message = refused.message
    else if (!missingWhen) message = 'The file gives no wording for this instruction.'
    else if (!missingText) message = 'The file doesn’t say when this instruction applies.'
    return { ...row, outcome: 'needs-input', message, need: { kind: 'wording', text: missingText, when: missingWhen } }
  }

  const replaces = raw.replaces.trim() === '' ? null : tidy(raw.replaces)
  const variants = new Map<string, Variant>()
  const effects: Effect[] = []

  for (const agent of dir.agents) {
    if (!targets.ids.has(agent.id)) continue
    const before = wordingOf(agent, key)
    const effect = (kind: EffectKind, after: Wording | null) => effects.push({ agentId: agent.id, kind, before, after })

    if (action === 'remove') {
      if (before) effect('change', null)
      else effect('absent', null)
      continue
    }
    if (!before) {
      if (action === 'add') effect('change', { text: newText!, when: newWhen! })
      else effect('absent', null)
      continue
    }

    const after: Wording = { text: newText ?? before.text, when: newWhen ?? before.when }
    if (sameWording(before, after)) {
      effect('same', before)
      continue
    }
    // An add never overwrites an instruction of the same name without asking, and
    // an update only overwrites the wording the file says it replaces.
    const expected = action === 'update' && (replaces === null || before.text === replaces || before.text === after.text)
    if (expected) {
      effect('change', after)
      continue
    }
    const id = variantId(before)
    const variant = variants.get(id) ?? { id, wording: before, agentIds: [], answer: fix?.variants?.[id] }
    variant.agentIds.push(agent.id)
    variants.set(id, variant)
    if (variant.answer === 'replace') effect('change', after)
    else if (variant.answer === 'keep') effect('kept', before)
    else effect('ask', after)
  }

  row.effects = effects
  row.counts = countEffects(effects)
  row.variants = [...variants.values()]
  const shown = effects.filter((effect) => effect.kind === (row.counts.change > 0 ? 'change' : 'ask'))
  row.before = usual(shown.map((effect) => effect.before))
  row.after = usual(shown.map((effect) => effect.after)) ?? row.after

  if (row.counts.ask > 0) {
    const has = row.counts.ask === 1 ? 'has' : 'have'
    return {
      ...row,
      outcome: 'needs-input',
      message:
        action === 'add'
          ? `${count(row.counts.ask, 'agent')} already ${has} an instruction called “${name}”, worded differently.`
          : `${count(row.counts.ask, 'agent')} ${has} other wording than the file expected.`,
      need: { kind: 'differs', variants: row.variants },
    }
  }
  if (row.counts.change === 0) {
    return { ...row, outcome: 'no-change', message: `Nothing to change: ${untouchedText(row.counts)}.` }
  }
  return { ...row, outcome: 'will-apply' }
}

/**
 * Rows that write to the same instruction on the same agent. A later row that
 * saves the same wording is a repeat and applies once. Rows that save different
 * wording all need input until the person leaves all but one of them out.
 */
function settleOverlaps(plan: PlannedRow[]): void {
  const first = new Map<string, { line: number; after: Wording | null }>()
  const conflicts = new Map<number, Map<number, number>>()
  const repeats = new Map<number, Set<number>>()

  const clash = (a: number, b: number) => {
    const others = conflicts.get(a) ?? new Map<number, number>()
    others.set(b, (others.get(b) ?? 0) + 1)
    conflicts.set(a, others)
  }

  for (const row of plan) {
    if (row.outcome !== 'will-apply' || row.excluded) continue
    for (const effect of row.effects) {
      if (effect.kind !== 'change') continue
      const pair = `${effect.agentId}\n${row.key}`
      const earlier = first.get(pair)
      if (!earlier) {
        first.set(pair, { line: row.line, after: effect.after })
      } else if (sameWording(earlier.after, effect.after)) {
        effect.kind = 'same'
        const lines = repeats.get(row.line) ?? new Set<number>()
        lines.add(earlier.line)
        repeats.set(row.line, lines)
      } else {
        clash(earlier.line, row.line)
        clash(row.line, earlier.line)
      }
    }
  }

  for (const row of plan) {
    const others = conflicts.get(row.line)
    const repeated = repeats.get(row.line)
    if (repeated) row.counts = countEffects(row.effects)
    if (others) {
      const otherLines = [...others.keys()].sort((a, b) => a - b)
      const agents = Math.max(...others.values())
      const rowsText = otherLines.length === 1 ? `Row ${otherLines[0]} gives` : `Rows ${listOf(otherLines.map(String))} give`
      const all = agents === row.counts.change
      const who = all ? (agents === 1 ? 'the same agent' : `the same ${agents} agents`) : `${agents} of the same agents`
      row.outcome = 'needs-input'
      row.need = { kind: 'conflict', otherLines, agents }
      row.message = `${rowsText} ${who} different wording for this instruction.`
    } else if (repeated && row.counts.change === 0) {
      const lines = [...repeated].sort((a, b) => a - b)
      row.outcome = 'no-change'
      row.message = lines.length === 1 ? `Repeats row ${lines[0]}.` : `Repeats rows ${listOf(lines.map(String))}.`
    }
  }
}

const everyReply = (wording: Wording | null) => (wording?.when === EVERY_REPLY ? 1 : 0)

export interface Projection {
  /** Instructions the agent applies on every reply today. */
  now: number
  /** The same count once the batch's rows that will apply are saved. */
  after: number
}

/** Each agent's every-reply count today and after the rows that will apply. */
export function projectLoads(agents: readonly Agent[], plan: readonly PlannedRow[]): Map<string, Projection> {
  const loads = new Map<string, Projection>()
  for (const agent of agents) {
    const now = loadOf(agent)
    loads.set(agent.id, { now, after: now })
  }
  for (const row of plan) {
    if (row.outcome !== 'will-apply' || row.excluded) continue
    for (const effect of row.effects) {
      if (effect.kind !== 'change') continue
      const load = loads.get(effect.agentId)
      if (load) load.after += everyReply(effect.after) - everyReply(effect.before)
    }
  }
  return loads
}

/** True when the batch takes an agent from under the limit to the limit or past it. */
export function pushedOver(load: Projection): boolean {
  return load.now < TOO_MANY && load.after >= TOO_MANY
}

function flagRisks(plan: PlannedRow[], agents: readonly Agent[]): void {
  const loads = projectLoads(agents, plan)
  for (const row of plan) {
    if (row.outcome !== 'will-apply' || row.excluded) continue
    const risks: RowRisk[] = []
    if (row.action === 'remove') risks.push({ risk: 'delete', agents: row.counts.change })
    let raised = 0
    let tooMany = 0
    for (const effect of row.effects) {
      if (effect.kind !== 'change' || everyReply(effect.after) <= everyReply(effect.before)) continue
      raised++
      const load = loads.get(effect.agentId)
      if (load && pushedOver(load)) tooMany++
    }
    if (raised > 0) risks.push({ risk: 'every-reply', agents: raised })
    if (tooMany > 0) risks.push({ risk: 'too-many', agents: tooMany })
    row.risks = risks
  }
}

/**
 * Plans every row of a file against the saved instructions. This is a pure
 * function: the same rows, agents and answers always give the same plan.
 */
export function planRows(rows: readonly FileRow[], agents: readonly Agent[], options: PlanOptions = {}): PlannedRow[] {
  const dir = directoryOf(agents)
  const plan = rows.map((row) => planRow(row, dir, options.fixes?.[row.line], options.excluded?.has(row.line) ?? false))
  // A problem row is already left out, so it is never also "excluded".
  for (const row of plan) if (row.outcome === 'problem') row.excluded = false
  settleOverlaps(plan)
  flagRisks(plan, agents)
  return plan
}

export interface PlanSummary {
  /** Rows in each group, not counting excluded rows. */
  counts: Record<Outcome, number>
  excluded: number
  /** The rows that will be applied, in file order. */
  rows: PlannedRow[]
  /** How many instructions those rows change, counting each agent. */
  changes: number
  /** How many of those rows carry at least one flag. */
  flagged: number
  agentsTouched: number
}

export function summarize(plan: readonly PlannedRow[]): PlanSummary {
  const counts: Record<Outcome, number> = { problem: 0, 'needs-input': 0, 'will-apply': 0, 'no-change': 0 }
  let excluded = 0
  for (const row of plan) {
    if (row.excluded) excluded++
    else counts[row.outcome]++
  }
  const rows = plan.filter((row) => row.outcome === 'will-apply' && !row.excluded)
  const touched = new Set<string>()
  let changes = 0
  for (const row of rows) {
    for (const effect of row.effects) {
      if (effect.kind !== 'change') continue
      changes++
      touched.add(effect.agentId)
    }
  }
  return {
    counts,
    excluded,
    rows,
    changes,
    flagged: rows.filter((row) => row.risks.length > 0).length,
    agentsTouched: touched.size,
  }
}

export interface FleetLoad {
  /** Agents at or past the limit today. */
  now: number
  /** Agents at or past the limit once the batch is applied. */
  after: number
  /** Agents the batch takes to the limit. */
  pushed: number
}

export function fleetLoad(loads: ReadonlyMap<string, Projection>): FleetLoad {
  const fleet: FleetLoad = { now: 0, after: 0, pushed: 0 }
  for (const load of loads.values()) {
    if (load.now >= TOO_MANY) fleet.now++
    if (load.after >= TOO_MANY) fleet.after++
    if (pushedOver(load)) fleet.pushed++
  }
  return fleet
}
