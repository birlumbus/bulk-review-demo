import type { Outcome, Risk } from '../domain/plan'
import { displayValue } from '../domain/settings'
import type { SettingKey } from '../domain/types'
import { Icon, cx, type IconName } from './primitives'

/**
 * An old value struck through beside the value that replaces it. The words
 * "was" and "now" are there for screen readers, which do not all announce
 * struck-through text.
 */
export function ValueChange({ setting, before, after }: { setting: SettingKey; before: string | null; after: string | null }) {
  return (
    <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
      {before === null ? (
        <span className="text-ink-3">
          <span className="sr-only">Was </span>Not set
        </span>
      ) : (
        <del className="text-ink-3 line-through decoration-problem decoration-[1.5px]">
          <span className="sr-only">Was </span>
          {displayValue(setting, before)}
        </del>
      )}
      <span className="inline-flex min-w-0 items-baseline gap-x-2">
        <Icon name="arrowRight" className="translate-y-[3px] text-ink-3" />
        {after === null ? (
          <ins className="text-ink-2 italic">
            <span className="sr-only">now </span>Removed
          </ins>
        ) : (
          <ins className="rounded bg-apply-soft px-1.5 font-medium text-ink">
            <span className="sr-only">now </span>
            {displayValue(setting, after)}
          </ins>
        )}
      </span>
    </span>
  )
}

export const RISK_META: Record<Risk, { label: string; detail: string; tone: 'problem' | 'ask' }> = {
  delete: {
    label: 'Deletes a value',
    detail: 'The saved value is removed, not replaced.',
    tone: 'problem',
  },
  'shop-off': {
    label: 'Shop is switched off',
    detail: 'Customers can’t see this shop at the moment, so the change may not be meant for it.',
    tone: 'ask',
  },
  'closes-day': {
    label: 'Closes a day',
    detail: 'The shop is open on this day now and would be shown as closed.',
    tone: 'ask',
  },
}

export function RiskBadges({ risks }: { risks: readonly Risk[] }) {
  if (risks.length === 0) return null
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {risks.map((risk) => {
        const meta = RISK_META[risk]
        return (
          <span
            key={risk}
            className={cx(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] leading-5 font-medium',
              meta.tone === 'problem' ? 'bg-problem-soft text-problem' : 'bg-ask-soft text-ask',
            )}
          >
            <Icon name="warning" className="size-3.5" />
            <span className="sr-only">Risky: </span>
            {meta.label}
          </span>
        )
      })}
    </span>
  )
}

export const OUTCOME_META: Record<
  Outcome,
  { label: string; blurb: string; empty: string; icon: IconName; chip: string; bar: string }
> = {
  problem: {
    label: 'Problems',
    blurb: 'These rows can’t be used and will be left out. To include them, correct the file and upload it again.',
    empty: 'No problems found.',
    icon: 'cross',
    chip: 'bg-problem-soft text-problem',
    bar: 'bg-problem',
  },
  'needs-input': {
    label: 'Needs input',
    blurb: 'These rows are missing an answer only a person can give. Answer them here, or they will be left out.',
    empty: 'Nothing is waiting for an answer.',
    icon: 'question',
    chip: 'bg-ask-soft text-ask',
    bar: 'bg-ask',
  },
  'will-apply': {
    label: 'Will apply',
    blurb: 'These rows change a saved value. Exclude any that should not go ahead.',
    empty: 'No rows are ready to apply yet.',
    icon: 'check',
    chip: 'bg-apply-soft text-apply',
    bar: 'bg-apply',
  },
  'no-change': {
    label: 'No change',
    blurb: 'These rows match what is already saved, so nothing will happen.',
    empty: 'Every usable row changes something.',
    icon: 'equals',
    chip: 'bg-same-soft text-same',
    bar: 'bg-same',
  },
}

export function OutcomeChip({ outcome, className }: { outcome: Outcome; className?: string }) {
  const meta = OUTCOME_META[outcome]
  return (
    <span className={cx('inline-grid size-6 shrink-0 place-items-center rounded-md', meta.chip, className)}>
      <Icon name={meta.icon} />
    </span>
  )
}
