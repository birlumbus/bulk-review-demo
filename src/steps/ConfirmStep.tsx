import { useId, useMemo, useRef, useState } from 'react'
import { leftOutOf, type LeftOut } from '../domain/apply'
import type { ChangeFile } from '../domain/csv'
import { count, listOf } from '../domain/format'
import type { PlanSummary, PlannedRow, Risk } from '../domain/plan'
import { settingDef } from '../domain/settings'
import { UNDO_WINDOW_DAYS } from '../domain/undo'
import { RISK_META, RiskBadges, ValueChange } from '../ui/change'
import { Button, Icon, Panel, cx } from '../ui/primitives'

interface ConfirmStepProps {
  file: ChangeFile
  plan: PlannedRow[]
  summary: PlanSummary
  onBack: () => void
  onApply: () => void
}

export function leftOutText(leftOut: LeftOut): string {
  const parts = [
    leftOut.problems > 0 && count(leftOut.problems, 'problem'),
    leftOut.needsInput > 0 && `${leftOut.needsInput} without an answer`,
    leftOut.excluded > 0 && `${leftOut.excluded} excluded by you`,
    leftOut.noChange > 0 && `${leftOut.noChange} with no change`,
  ].filter((part): part is string => Boolean(part))
  return listOf(parts)
}

export function ConfirmStep({ file, plan, summary, onBack, onApply }: ConfirmStepProps) {
  const ackId = useId()
  const ackRef = useRef<HTMLInputElement>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [ackMissing, setAckMissing] = useState(false)
  const [flaggedOnly, setFlaggedOnly] = useState(false)

  const { changes, flagged } = summary
  const leftOut = leftOutOf(plan)
  const leftOutTotal = leftOut.problems + leftOut.needsInput + leftOut.excluded + leftOut.noChange

  // Flagged changes first, each part in file order.
  const ordered = useMemo(
    () => [...changes.filter((row) => row.risks.length > 0), ...changes.filter((row) => row.risks.length === 0)],
    [changes],
  )
  const shown = flaggedOnly ? ordered.filter((row) => row.risks.length > 0) : ordered
  const risksPresent = useMemo(() => {
    const all = new Set<Risk>(changes.flatMap((row) => row.risks))
    return (Object.keys(RISK_META) as Risk[]).filter((risk) => all.has(risk))
  }, [changes])

  const apply = () => {
    if (flagged > 0 && !acknowledged) {
      setAckMissing(true)
      ackRef.current?.focus()
      return
    }
    onApply()
  }

  return (
    <div>
      <p className="max-w-prose text-ink-2">
        These are the only values that will change when <span className="font-mono text-sm text-ink">{file.name}</span>{' '}
        is applied: {count(changes.length, 'change')} across {count(summary.shopsTouched, 'shop')}
        {flagged > 0 ? `, ${flagged} of them flagged as risky` : ''}.
        {leftOutTotal > 0 && ` Left out: ${leftOutText(leftOut)}.`}
      </p>

      {flagged > 0 && flagged < changes.length && (
        <div className="mt-4">
          <Button size="sm" aria-pressed={flaggedOnly} onClick={() => setFlaggedOnly((only) => !only)}>
            <Icon name="warning" className={flaggedOnly ? 'text-ask' : 'text-ink-3'} />
            {flaggedOnly ? 'Showing flagged only' : 'Show flagged only'}
          </Button>
        </div>
      )}

      <Panel className="mt-3 overflow-hidden">
        <table role="table" className="stack-table w-full border-collapse text-left">
          <caption className="sr-only">
            Changes to apply. Each row shows the saved value, struck through, and the value that replaces it. Flagged
            changes are listed first.
          </caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-line bg-sunken/60 text-[13px] text-ink-2">
              <Th>Shop</Th>
              <Th>Setting</Th>
              <Th>Change</Th>
              <Th>Flags</Th>
              <Th className="text-right">Row</Th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-line">
            {shown.map((row) => (
              <tr
                key={row.line}
                role="row"
                className={cx('align-top max-sm:px-4 max-sm:py-3', row.risks.length > 0 && 'bg-ask-soft/40')}
              >
                <th role="rowheader" scope="row" className="font-medium sm:px-4 sm:py-2.5 sm:whitespace-nowrap">
                  {row.shop?.name}
                </th>
                <td role="cell" className="text-ink-2 max-sm:text-sm sm:px-4 sm:py-2.5 sm:whitespace-nowrap">
                  {row.setting && settingDef(row.setting).label}
                </td>
                <td role="cell" className="max-sm:mt-1.5 sm:px-4 sm:py-2.5">
                  {row.setting && <ValueChange setting={row.setting} before={row.before ?? null} after={row.after ?? null} />}
                </td>
                <td role="cell" className={cx('sm:px-4 sm:py-2.5', row.risks.length > 0 && 'max-sm:mt-2')}>
                  <RiskBadges risks={row.risks} />
                  {row.risks.length === 0 && <span className="sr-only">None</span>}
                </td>
                <td role="cell" className="text-[13px] text-ink-3 tabular-nums max-sm:mt-1.5 sm:px-4 sm:py-2.5 sm:text-right sm:leading-6">
                  <span className="sm:hidden">Row </span>
                  {row.line}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      {risksPresent.length > 0 && (
        <div className="mt-4 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold">Why changes are flagged</h3>
          <dl className="mt-1.5 space-y-1 text-sm">
            {risksPresent.map((risk) => (
              <div key={risk} className="sm:flex sm:gap-2">
                <dt className="shrink-0 font-medium sm:w-40">{RISK_META[risk].label}</dt>
                <dd className="text-ink-2">{RISK_META[risk].detail}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-3 border-t border-line pt-3">
            <label htmlFor={ackId} className="flex items-start gap-2.5">
              <input
                id={ackId}
                ref={ackRef}
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => {
                  setAcknowledged(event.target.checked)
                  setAckMissing(false)
                }}
                aria-invalid={ackMissing ? true : undefined}
                aria-describedby={ackMissing ? `${ackId}-error` : undefined}
                className={cx('mt-1 size-4 shrink-0 accent-ink', ackMissing && 'outline-2 outline-offset-2 outline-problem')}
              />
              <span className="font-medium">
                I have checked the {flagged === 1 ? 'flagged change' : `${flagged} flagged changes`}
              </span>
            </label>
            {ackMissing && (
              <p id={`${ackId}-error`} role="alert" className="mt-1.5 ml-6.5 text-sm text-problem">
                Tick this box to apply a batch that has flagged changes.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-3">
          The batch can be undone for {UNDO_WINDOW_DAYS} days under Recent changes.
        </p>
        <div className="flex gap-2">
          <Button onClick={onBack} className="max-sm:flex-1">
            <Icon name="arrowLeft" />
            Back to preview
          </Button>
          <Button variant="primary" onClick={apply} className="max-sm:flex-1">
            Apply {count(changes.length, 'change')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Th({ children, className }: { children: string; className?: string }) {
  return (
    <th role="columnheader" scope="col" className={cx('px-4 py-2 font-medium', className)}>
      {children}
    </th>
  )
}
