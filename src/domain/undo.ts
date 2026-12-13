import type { AppliedChange, Batch } from './apply'
import { revisionOf, writeRevisions, type Agent, type Wording, type Write } from './types'

/**
 * Undo puts back what a batch changed, with two limits.
 *
 * 1. A batch can be undone for 30 days after it was applied.
 * 2. Undo never overwrites a later edit. An instruction is restored only where
 *    the batch's own write is still the latest one. If someone has changed it
 *    since, by hand or with another batch, it is skipped and reported.
 */

export const UNDO_WINDOW_DAYS = 30
export const DAY_MS = 24 * 60 * 60 * 1000

export type SkipReason =
  | { kind: 'edited-by-hand'; at: number }
  | { kind: 'changed-by-batch'; batchId: string; at: number }
  /** The instruction is not this batch's write, though nothing later is on record. */
  | { kind: 'not-this-batch' }

export interface SkippedChange {
  line: number
  agentId: string
  key: string
  name: string
  reason: SkipReason
  /** The wording that stays in place. Null means the instruction stays removed. */
  kept: Wording | null
}

export interface UndoPlan {
  restore: AppliedChange[]
  skip: SkippedChange[]
}

export interface UndoRecord {
  at: number
  /** The agents and instructions that were put back. */
  restored: { agentId: string; key: string }[]
  skipped: SkippedChange[]
}

export type UndoStatus =
  | { state: 'available'; until: number }
  | { state: 'expired'; endedAt: number }
  | { state: 'undone'; at: number }

export function undoDeadline(batch: Batch): number {
  return batch.appliedAt + UNDO_WINDOW_DAYS * DAY_MS
}

export function undoStatus(batch: Batch, now: number): UndoStatus {
  if (batch.undone) return { state: 'undone', at: batch.undone.at }
  const until = undoDeadline(batch)
  return now <= until ? { state: 'available', until } : { state: 'expired', endedAt: until }
}

/** Works out what undoing a batch would restore and what it would skip, without changing anything. */
export function planUndo(batch: Batch, agents: readonly Agent[]): UndoPlan {
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const names = new Map(batch.rows.map((row) => [row.key, row.name]))
  const plan: UndoPlan = { restore: [], skip: [] }

  for (const change of batch.changes) {
    const agent = byId.get(change.agentId)
    const current = agent ? revisionOf(agent, change.key) : null
    const source = current?.source

    if (current && source?.kind === 'batch' && source.batchId === batch.id) {
      plan.restore.push(change)
      continue
    }

    let reason: SkipReason = { kind: 'not-this-batch' }
    if (current && source?.kind === 'hand') reason = { kind: 'edited-by-hand', at: current.at }
    if (current && source?.kind === 'batch') reason = { kind: 'changed-by-batch', batchId: source.batchId, at: current.at }

    plan.skip.push({
      line: change.line,
      agentId: change.agentId,
      key: change.key,
      name: current?.name ?? names.get(change.key) ?? change.key,
      reason,
      kept: current?.value ?? null,
    })
  }

  return plan
}

/**
 * Undoes a batch. Each restored instruction goes back to the whole record it
 * had before the batch, including who wrote it, so undoing an older batch
 * afterwards still works.
 */
export function undoBatch(agents: readonly Agent[], batch: Batch, now: number): { agents: Agent[]; batch: Batch } {
  const status = undoStatus(batch, now)
  if (status.state === 'undone') throw new Error('This batch has already been undone.')
  if (status.state === 'expired') throw new Error(`Undo is only available for ${UNDO_WINDOW_DAYS} days.`)

  const plan = planUndo(batch, agents)
  const writes: Write[] = plan.restore.map((change) => ({ agentId: change.agentId, key: change.key, revision: change.before }))

  return {
    agents: writeRevisions(agents, writes),
    batch: {
      ...batch,
      undone: {
        at: now,
        restored: plan.restore.map((change) => ({ agentId: change.agentId, key: change.key })),
        skipped: plan.skip,
      },
    },
  }
}
