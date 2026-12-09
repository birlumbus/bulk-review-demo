import type { FileRow } from './csv'
import { CLOSED, checkValue, displayValue, findSetting, looseKey, type SettingDef } from './settings'
import { valueOf, type SettingKey, type Shop } from './types'

/**
 * Row planning: decides what each row of a change file would do, without
 * changing anything. Every row lands in exactly one of four groups.
 *
 *   problem      The row can't be used: unknown shop, unknown setting or unknown action.
 *   needs-input  The row is understood but a person has to supply something:
 *                a missing or invalid value, which of several shops is meant,
 *                or which of two conflicting rows to use.
 *   will-apply   The row changes a saved value.
 *   no-change    The row matches what is already saved.
 *
 * The rule throughout is not to guess. A shop name that is only close to a real
 * one is a question for the person, never a silent match.
 */

export type Outcome = 'problem' | 'needs-input' | 'will-apply' | 'no-change'

export const OUTCOMES: readonly Outcome[] = ['problem', 'needs-input', 'will-apply', 'no-change']

export type Action = 'set' | 'delete'

/** Reasons a change is flagged for a closer look before it is applied. */
export type Risk = 'delete' | 'shop-off' | 'closes-day'

export type Need =
  | { kind: 'value'; why: 'missing' | 'invalid' }
  | { kind: 'shop'; candidates: { id: string; name: string }[] }
  | { kind: 'conflict'; otherLines: number[] }

/** An answer a person gave for a row that needed input. */
export interface Fix {
  shopId?: string
  value?: string
}

export type Fixes = Readonly<Record<number, Fix>>

export interface PlannedRow {
  line: number
  raw: FileRow
  outcome: Outcome
  /** One plain sentence saying why the row is in its group. */
  message: string
  /** Left out by the person. An excluded row keeps its group but is never applied. */
  excluded: boolean
  /** True when an answer from the person was used to plan this row. */
  fixed: boolean
  shop?: { id: string; name: string; active: boolean }
  setting?: SettingKey
  action?: Action
  before?: string | null
  after?: string | null
  risks: Risk[]
  need?: Need
}

export interface PlanOptions {
  fixes?: Fixes
  excluded?: ReadonlySet<number>
}

const ACTIONS: Record<string, Action> = {
  '': 'set',
  set: 'set',
  update: 'set',
  delete: 'delete',
  remove: 'delete',
  clear: 'delete',
}

interface Target {
  shop: Shop
  def: SettingDef
  action: Action
  /** The value to save, already checked and normalised. Null for a delete. */
  after: string | null
}

interface Draft {
  row: FileRow
  fixed: boolean
  /** Set when the row stops at a problem or a question. */
  stopped?: Pick<PlannedRow, 'outcome' | 'message' | 'need' | 'shop' | 'setting' | 'action'>
  /** Set when the row names a real shop, a real setting and a usable value. */
  target?: Target
  repeatOf?: number
  conflictWith?: number[]
}

function shopRef(shop: Shop) {
  return { id: shop.id, name: shop.name, active: shop.active }
}

function draftRow(row: FileRow, shops: readonly Shop[], fix: Fix | undefined): Draft {
  const draft: Draft = { row, fixed: false }
  const problem = (message: string): Draft => ({ ...draft, stopped: { outcome: 'problem', message } })

  const action = ACTIONS[row.action.trim().toLowerCase()]
  if (!action) return problem(`“${row.action}” is not an action. Use set or delete.`)

  if (!row.setting) return problem('The setting column is empty.')
  const def = findSetting(row.setting)
  if (!def) return problem(`“${row.setting}” is not a setting that can be changed here.`)

  if (!row.shop) return problem('The shop column is empty.')
  let shop = fix?.shopId ? shops.find((candidate) => candidate.id === fix.shopId) : undefined
  if (shop) {
    draft.fixed = true
  } else {
    const wanted = looseKey(row.shop)
    shop = shops.find((candidate) => looseKey(candidate.name) === wanted || looseKey(candidate.id) === wanted)
    if (!shop) {
      const candidates = shops.filter((candidate) => looseKey(candidate.name).includes(wanted))
      if (candidates.length === 0) return problem(`No shop is called “${row.shop}”.`)
      return {
        ...draft,
        stopped: {
          outcome: 'needs-input',
          message:
            candidates.length === 1
              ? `“${row.shop}” is not the full name of a shop.`
              : `“${row.shop}” could be more than one shop.`,
          need: { kind: 'shop', candidates: candidates.map(({ id, name }) => ({ id, name })) },
          setting: def.key,
          action,
        },
      }
    }
  }

  if (action === 'delete') return { ...draft, target: { shop, def, action, after: null } }

  const usingFix = fix?.value !== undefined
  const rawValue = usingFix ? (fix.value as string) : row.value
  const needValue = (why: 'missing' | 'invalid', message: string): Draft => ({
    ...draft,
    stopped: {
      outcome: 'needs-input',
      message,
      need: { kind: 'value', why },
      shop: shopRef(shop),
      setting: def.key,
      action,
    },
  })

  if (rawValue.trim() === '') return needValue('missing', `The file gives no value for ${def.phrase}.`)
  const checked = checkValue(def.key, rawValue)
  if (!checked.ok) return needValue('invalid', checked.message)

  return { ...draft, fixed: draft.fixed || usingFix, target: { shop, def, action, after: checked.value } }
}

function rowsText(lines: number[]): string {
  const sorted = [...lines].sort((a, b) => a - b)
  if (sorted.length === 1) return `Row ${sorted[0]}`
  return `Rows ${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1]}`
}

/** Rows that target the same setting of the same shop either repeat each other or conflict. */
function markRepeatsAndConflicts(drafts: Draft[], excluded: ReadonlySet<number>) {
  const groups = new Map<string, Draft[]>()
  for (const draft of drafts) {
    if (!draft.target || excluded.has(draft.row.line)) continue
    const key = `${draft.target.shop.id}|${draft.target.def.key}`
    groups.set(key, [...(groups.get(key) ?? []), draft])
  }

  for (const group of groups.values()) {
    const first = group[0]
    if (!first?.target || group.length < 2) continue
    const firstTarget = first.target
    const allSame = group.every(
      (draft) => draft.target?.action === firstTarget.action && draft.target?.after === firstTarget.after,
    )
    for (const draft of group) {
      if (allSame) {
        if (draft !== first) draft.repeatOf = first.row.line
      } else {
        draft.conflictWith = group.filter((other) => other !== draft).map((other) => other.row.line)
      }
    }
  }
}

export function risksFor(shop: Shop, def: SettingDef, action: Action, before: string | null, after: string | null): Risk[] {
  const risks: Risk[] = []
  if (action === 'delete') risks.push('delete')
  if (!shop.active) risks.push('shop-off')
  if (def.kind === 'hours' && after === CLOSED && before !== null && before !== CLOSED) risks.push('closes-day')
  return risks
}

function finish(draft: Draft, excluded: ReadonlySet<number>): PlannedRow {
  const base = { line: draft.row.line, raw: draft.row, fixed: draft.fixed, risks: [] as Risk[] }

  if (draft.stopped) {
    return {
      ...base,
      ...draft.stopped,
      // A problem row is already left out, so there is nothing to exclude.
      excluded: draft.stopped.outcome !== 'problem' && excluded.has(draft.row.line),
    }
  }

  const { shop, def, action, after } = draft.target as Target
  const before = valueOf(shop, def.key)
  const common = {
    ...base,
    excluded: excluded.has(draft.row.line),
    shop: shopRef(shop),
    setting: def.key,
    action,
    before,
    after,
  }

  if (draft.conflictWith) {
    const others = rowsText(draft.conflictWith)
    const verb = draft.conflictWith.length === 1 ? 'also changes' : 'also change'
    return {
      ...common,
      outcome: 'needs-input',
      message: `${others} ${verb} ${def.phrase} at ${shop.name}, to something different.`,
      need: { kind: 'conflict', otherLines: [...draft.conflictWith].sort((a, b) => a - b) },
    }
  }

  if (draft.repeatOf !== undefined) {
    return { ...common, outcome: 'no-change', message: `Repeats row ${draft.repeatOf}.` }
  }

  if (action === 'delete' && before === null) {
    return { ...common, outcome: 'no-change', message: 'There is no value to remove.' }
  }
  if (action === 'set' && before === after) {
    return { ...common, outcome: 'no-change', message: `Already ${displayValue(def.key, before)}.` }
  }

  return {
    ...common,
    outcome: 'will-apply',
    message:
      action === 'delete'
        ? 'Removes the saved value.'
        : before === null
          ? 'Adds a value where none is saved.'
          : 'Replaces the saved value.',
    risks: risksFor(shop, def, action, before, after),
  }
}

/**
 * Plans every row of a file against the current shop data. Pure: the same
 * rows, shops, answers and exclusions always give the same plan.
 */
export function planRows(rows: readonly FileRow[], shops: readonly Shop[], options: PlanOptions = {}): PlannedRow[] {
  const fixes = options.fixes ?? {}
  const excluded = options.excluded ?? new Set<number>()
  const drafts = rows.map((row) => draftRow(row, shops, fixes[row.line]))
  markRepeatsAndConflicts(drafts, excluded)
  return drafts.map((draft) => finish(draft, excluded))
}

export interface PlanSummary {
  /** Rows per group, not counting rows the person excluded. */
  counts: Record<Outcome, number>
  excluded: number
  /** The rows that would be applied, in file order. */
  changes: PlannedRow[]
  flagged: number
  shopsTouched: number
}

export function summarize(plan: readonly PlannedRow[]): PlanSummary {
  const counts: Record<Outcome, number> = { problem: 0, 'needs-input': 0, 'will-apply': 0, 'no-change': 0 }
  let excluded = 0
  for (const row of plan) {
    if (row.excluded) excluded++
    else counts[row.outcome]++
  }
  const changes = plan.filter((row) => row.outcome === 'will-apply' && !row.excluded)
  return {
    counts,
    excluded,
    changes,
    flagged: changes.filter((row) => row.risks.length > 0).length,
    shopsTouched: new Set(changes.map((row) => row.shop?.id)).size,
  }
}
