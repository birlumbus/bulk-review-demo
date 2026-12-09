import type { PlannedRow, Risk } from './plan'
import { revisionOf, writeRevision, type Revision, type SettingKey, type Shop } from './types'
import type { UndoRecord } from './undo'

/** One value a batch wrote, with the full revision it replaced so undo can put it back. */
export interface AppliedChange {
  line: number
  shopId: string
  shopName: string
  setting: SettingKey
  /** The revision that was saved before this batch. Null when nothing had ever been saved. */
  before: Revision | null
  after: string | null
  risks: Risk[]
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
 * Applies the rows of a plan that are in "will apply" and not excluded, and
 * returns the new shop data with a record of the batch. Nothing else in the
 * plan is written.
 */
export function applyBatch(
  shops: readonly Shop[],
  plan: readonly PlannedRow[],
  meta: { id: string; fileName: string; at: number },
): { shops: Shop[]; batch: Batch } {
  let next = [...shops]
  const changes: AppliedChange[] = []

  for (const row of plan) {
    if (row.outcome !== 'will-apply' || row.excluded) continue
    if (!row.shop || !row.setting || row.after === undefined) continue
    const shop = next.find((candidate) => candidate.id === row.shop?.id)
    if (!shop) continue

    changes.push({
      line: row.line,
      shopId: shop.id,
      shopName: shop.name,
      setting: row.setting,
      before: revisionOf(shop, row.setting),
      after: row.after,
      risks: row.risks,
    })
    next = writeRevision(next, shop.id, row.setting, {
      value: row.after,
      source: { kind: 'batch', batchId: meta.id },
      at: meta.at,
    })
  }

  return {
    shops: next,
    batch: { id: meta.id, fileName: meta.fileName, appliedAt: meta.at, changes, leftOut: leftOutOf(plan) },
  }
}

/**
 * Saves one value edited by a person. Saving the value that is already there
 * is not an edit and leaves the record alone.
 */
export function editByHand(
  shops: readonly Shop[],
  shopId: string,
  setting: SettingKey,
  value: string | null,
  at: number,
): Shop[] {
  const shop = shops.find((candidate) => candidate.id === shopId)
  if (!shop) return [...shops]
  if ((revisionOf(shop, setting)?.value ?? null) === value) return [...shops]
  return writeRevision(shops, shopId, setting, { value, source: { kind: 'hand' }, at })
}
