import type { AppliedChange, Batch } from './apply'
import { revisionOf, writeRevision, type SettingKey, type Shop } from './types'

/**
 * Undo rules.
 *
 *   1. A batch can be undone for 30 days after it was applied, once.
 *   2. Undo puts back the revision that was saved before the batch, but only
 *      where the batch's own write is still the latest one.
 *   3. A value that was written again after the batch, by hand or by another
 *      batch, is skipped. The newer value stays, and the undo record says
 *      which rows were skipped and why.
 */

export const UNDO_WINDOW_DAYS = 30
export const DAY_MS = 24 * 60 * 60 * 1000

export type SkipReason =
  | { kind: 'edited-by-hand'; at: number }
  | { kind: 'changed-by-batch'; batchId: string; at: number }
  /** The saved value is not this batch's write and has no later author on record. */
  | { kind: 'not-this-batch' }

export interface SkippedChange {
  line: number
  shopId: string
  shopName: string
  setting: SettingKey
  /** The newer value that was left in place. */
  kept: string | null
  reason: SkipReason
}

export interface UndoPlan {
  restore: AppliedChange[]
  skip: SkippedChange[]
}

export interface UndoRecord {
  at: number
  /** File row numbers of the changes that were put back. */
  restored: number[]
  skipped: SkippedChange[]
}

export type UndoStatus =
  | { state: 'available'; until: number; daysLeft: number }
  | { state: 'expired'; endedAt: number }
  | { state: 'undone'; at: number }

export function undoDeadline(batch: Batch): number {
  return batch.appliedAt + UNDO_WINDOW_DAYS * DAY_MS
}

export function undoStatus(batch: Batch, now: number): UndoStatus {
  if (batch.undone) return { state: 'undone', at: batch.undone.at }
  const until = undoDeadline(batch)
  if (now > until) return { state: 'expired', endedAt: until }
  return { state: 'available', until, daysLeft: Math.ceil((until - now) / DAY_MS) }
}

/** Works out what undoing a batch would do right now, without doing it. */
export function planUndo(batch: Batch, shops: readonly Shop[]): UndoPlan {
  const plan: UndoPlan = { restore: [], skip: [] }

  for (const change of batch.changes) {
    const shop = shops.find((candidate) => candidate.id === change.shopId)
    const current = shop ? revisionOf(shop, change.setting) : null
    const source = current?.source

    if (source?.kind === 'batch' && source.batchId === batch.id) {
      plan.restore.push(change)
      continue
    }

    let reason: SkipReason = { kind: 'not-this-batch' }
    if (current && source?.kind === 'hand') reason = { kind: 'edited-by-hand', at: current.at }
    if (current && source?.kind === 'batch') reason = { kind: 'changed-by-batch', batchId: source.batchId, at: current.at }

    plan.skip.push({
      line: change.line,
      shopId: change.shopId,
      shopName: change.shopName,
      setting: change.setting,
      kept: current?.value ?? null,
      reason,
    })
  }

  return plan
}

/**
 * Undoes a batch: restores what can be restored, skips what was edited since,
 * and records both on the batch. Throws when the batch was already undone or
 * its 30 days have passed.
 */
export function undoBatch(shops: readonly Shop[], batch: Batch, now: number): { shops: Shop[]; batch: Batch } {
  const status = undoStatus(batch, now)
  if (status.state === 'undone') throw new Error('This batch has already been undone.')
  if (status.state === 'expired') throw new Error(`Undo is only available for ${UNDO_WINDOW_DAYS} days.`)

  const plan = planUndo(batch, shops)
  let next = [...shops]
  for (const change of plan.restore) {
    // Put back the whole earlier revision, including who wrote it, so an
    // older batch can still recognise its own value and be undone in turn.
    next = writeRevision(next, change.shopId, change.setting, change.before)
  }

  return {
    shops: next,
    batch: {
      ...batch,
      undone: { at: now, restored: plan.restore.map((change) => change.line), skipped: plan.skip },
    },
  }
}
