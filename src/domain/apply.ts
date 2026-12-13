import type { Action, PlannedRow, RowRisk } from './plan'
import { revisionOf, writeRevisions, type Agent, type Revision, type Wording, type Write } from './types'
import type { UndoRecord } from './undo'

/** One instruction on one agent, as a batch changed it. */
export interface AppliedChange {
  line: number
  agentId: string
  key: string
  /** The whole record the batch replaced, or null if the instruction had never been saved. */
  before: Revision | null
  /** What the batch saved. Null means it removed the instruction. */
  after: Wording | null
}

/** One row of the file as it was applied, for showing the batch later. */
export interface AppliedRow {
  line: number
  action: Action
  key: string
  name: string
  target: string
  /** The usual wording before and after. */
  before: Wording | null
  after: Wording | null
  agents: number
  risks: RowRisk[]
}

/** Rows of the file that were not applied, by reason. */
export interface LeftOut {
  problems: number
  needsInput: number
  excluded: number
  noChange: number
}

export interface Batch {
  id: string
  fileName: string
  appliedAt: number
  rows: AppliedRow[]
  changes: AppliedChange[]
  leftOut: LeftOut
  undone?: UndoRecord
}

export function leftOutOf(plan: readonly PlannedRow[]): LeftOut {
  const leftOut: LeftOut = { problems: 0, needsInput: 0, excluded: 0, noChange: 0 }
  for (const row of plan) {
    if (row.excluded) leftOut.excluded++
    else if (row.outcome === 'problem') leftOut.problems++
    else if (row.outcome === 'needs-input') leftOut.needsInput++
    else if (row.outcome === 'no-change') leftOut.noChange++
  }
  return leftOut
}

/**
 * Saves the rows of a plan that will apply and returns the new agent data with
 * a record of the batch. The record keeps what each instruction was before, so
 * the batch can be undone.
 */
export function applyBatch(
  agents: readonly Agent[],
  plan: readonly PlannedRow[],
  options: { id: string; fileName: string; at: number },
): { agents: Agent[]; batch: Batch } {
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const source = { kind: 'batch', batchId: options.id } as const
  const rows: AppliedRow[] = []
  const changes: AppliedChange[] = []
  const writes: Write[] = []

  for (const row of plan) {
    if (row.outcome !== 'will-apply' || row.excluded || !row.action || !row.key || !row.name) continue
    let applied = 0
    for (const effect of row.effects) {
      if (effect.kind !== 'change') continue
      const agent = byId.get(effect.agentId)
      if (!agent) continue
      applied++
      changes.push({
        line: row.line,
        agentId: agent.id,
        key: row.key,
        before: revisionOf(agent, row.key),
        after: effect.after,
      })
      writes.push({
        agentId: agent.id,
        key: row.key,
        revision: { name: row.name, value: effect.after, source, at: options.at },
      })
    }
    rows.push({
      line: row.line,
      action: row.action,
      key: row.key,
      name: row.name,
      target: row.target ?? '',
      before: row.before,
      after: row.after,
      agents: applied,
      risks: row.risks,
    })
  }

  return {
    agents: writeRevisions(agents, writes),
    batch: {
      id: options.id,
      fileName: options.fileName,
      appliedAt: options.at,
      rows,
      changes,
      leftOut: leftOutOf(plan),
    },
  }
}

/** A person changing or removing one instruction outside any batch. */
export function editByHand(
  agents: readonly Agent[],
  agentId: string,
  key: string,
  name: string,
  value: Wording | null,
  at: number,
): Agent[] {
  return writeRevisions(agents, [{ agentId, key, revision: { name, value, source: { kind: 'hand' }, at } }])
}
