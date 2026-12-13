import { diffWords } from '../domain/diff'
import { count } from '../domain/format'
import type { Action, Outcome, RowRisk } from '../domain/plan'
import { TOO_MANY, type Wording } from '../domain/types'
import { VERB } from './grid'
import { Icon, cx } from './primitives'

/** The kind of change, as a coloured word. The same colour marks the agents it reaches on the grid. */
export function Verb({ action }: { action: Action }) {
  return <span className={cx('font-medium', VERB[action].text)}>{VERB[action].label}</span>
}

const DEL = 'text-ink-3 line-through decoration-problem/70'
const INS = 'rounded-sm bg-apply-soft box-decoration-clone px-0.5'

/**
 * An instruction's wording as a change leaves it. New wording is shown as it
 * is, removed wording is struck through, and reworded wording shows only the
 * words that changed. The words "was" and "now" are there for screen readers,
 * which do not all announce struck-through text.
 */
export function WordingChange({ before, after }: { before: Wording | null; after: Wording | null }) {
  if (!before && !after) return null
  if (!after) {
    return (
      <del className={DEL}>
        <span className="sr-only">Removed: </span>
        {before!.text}
      </del>
    )
  }
  if (!before || before.text === after.text) return <span>{after.text}</span>
  return (
    <span>
      {diffWords(before.text, after.text).map((part, index) => (
        <span key={index}>
          {index > 0 && ' '}
          {part.kind === 'same' && part.text}
          {part.kind === 'removed' && (
            <del className={DEL}>
              <span className="sr-only">was </span>
              {part.text}
            </del>
          )}
          {part.kind === 'added' && (
            <ins className={INS}>
              <span className="sr-only">now </span>
              {part.text}
            </ins>
          )}
        </span>
      ))}
    </span>
  )
}

/** When an instruction applies, or how that changes. */
export function WhenChange({ before, after }: { before: Wording | null; after: Wording | null }) {
  const when = after?.when ?? before?.when
  if (!when) return null
  if (!before || !after || before.when === after.when) return <span>{when}</span>
  return (
    <span>
      <del className="line-through decoration-problem/70">
        <span className="sr-only">was </span>
        {before.when}
      </del>
      <Icon name="arrowRight" className="mx-1.5 inline size-3.5" />
      <ins className="rounded bg-apply-soft px-1 font-medium text-ink">
        <span className="sr-only">now </span>
        {after.when}
      </ins>
    </span>
  )
}

const RISK_DETAIL: Record<RowRisk['risk'], string> = {
  delete: 'The instruction is deleted from each agent, not replaced.',
  'every-reply': 'Each agent will apply this on every reply, not only when it comes up.',
  'too-many': `With ${TOO_MANY} or more instructions on every reply, an agent stops following them reliably.`,
}

export function riskLabel({ risk, agents }: RowRisk, applied = false): string {
  switch (risk) {
    case 'delete':
      return 'Removes an instruction'
    case 'every-reply':
      return 'Applies on every reply'
    case 'too-many':
      return applied ? `Left ${count(agents, 'agent')} with too many` : `${count(agents, 'agent')} would have too many`
  }
}

/** A flag is a warning icon and a short label. The longer reason is the tooltip. */
export function RiskBadges({ risks, applied = false }: { risks: readonly RowRisk[]; applied?: boolean }) {
  if (risks.length === 0) return null
  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      {risks.map((risk) => (
        <span
          key={risk.risk}
          title={RISK_DETAIL[risk.risk]}
          className={cx(
            'inline-flex items-baseline gap-1 text-[13px] font-medium whitespace-nowrap',
            risk.risk === 'delete' ? 'text-problem' : 'text-ask',
          )}
        >
          <Icon name="warning" className="size-3.5 translate-y-[2px]" />
          <span className="sr-only">Flagged: </span>
          {riskLabel(risk, applied)}
        </span>
      ))}
    </span>
  )
}

export const OUTCOME_META: Record<Outcome, { label: string; dot: string }> = {
  problem: { label: 'Problems', dot: 'bg-problem' },
  'needs-input': { label: 'Needs input', dot: 'bg-ask' },
  'will-apply': { label: 'Will apply', dot: 'bg-apply' },
  'no-change': { label: 'No change', dot: 'bg-same' },
}

/** The colour that marks a row group. It always sits beside the group's name. */
export function OutcomeDot({ outcome, className }: { outcome: Outcome; className?: string }) {
  return <span aria-hidden="true" className={cx('inline-block size-2 shrink-0 rounded-full', OUTCOME_META[outcome].dot, className)} />
}
