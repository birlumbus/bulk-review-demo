import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { leftOutOf, type LeftOut } from '../domain/apply'
import type { ChangeFile } from '../domain/csv'
import { count, listOf } from '../domain/format'
import { projectLoads, type PlanSummary, type PlannedRow } from '../domain/plan'
import type { Agent } from '../domain/types'
import { UNDO_WINDOW_DAYS } from '../domain/undo'
import { RiskBadges, Verb, WhenChange, WordingChange } from '../ui/change'
import { VERB } from '../ui/grid'
import { GridDock } from '../ui/GridDock'
import { Button, Icon, Panel, cx, isRowClick } from '../ui/primitives'
import { PlanGrid } from './PlanGrid'

interface ConfirmStepProps {
  agents: readonly Agent[]
  file: ChangeFile
  plan: PlannedRow[]
  summary: PlanSummary
  onBack: () => void
  onApply: () => void
  /** True on a first visit: the acknowledgement glows, then Apply. */
  cue: boolean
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

export function ConfirmStep({ agents, file, plan, summary, onBack, onApply, cue }: ConfirmStepProps) {
  const ackId = useId()
  const ackRef = useRef<HTMLInputElement>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [ackMissing, setAckMissing] = useState(false)
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [hovered, setHovered] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)

  const { rows, flagged } = summary
  const loads = useMemo(() => projectLoads(agents, plan), [agents, plan])
  const leftOut = leftOutOf(plan)
  const leftOutTotal = leftOut.problems + leftOut.needsInput + leftOut.excluded + leftOut.noChange

  // Flagged rows first, each part in file order.
  const ordered = useMemo(
    () => [...rows.filter((row) => row.risks.length > 0), ...rows.filter((row) => row.risks.length === 0)],
    [rows],
  )
  const shown = flaggedOnly ? ordered.filter((row) => row.risks.length > 0) : ordered
  const activeLine = hovered ?? pinned
  const active = rows.find((row) => row.line === activeLine) ?? null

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
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <p className="min-w-0 text-[13px] text-ink-3">
          <span className="font-mono font-medium text-ink">{file.name}</span> · {count(rows.length, 'row')} changing{' '}
          {count(summary.changes, 'instruction')} on {count(summary.agentsTouched, 'agent')}
          {flagged > 0 ? `, ${flagged} flagged` : ''}
          {leftOutTotal > 0 && <span className="block">Left out: {leftOutText(leftOut)}</span>}
        </p>
        {flagged > 0 && flagged < rows.length && (
          <Button
            size="sm"
            aria-pressed={flaggedOnly}
            onClick={() => setFlaggedOnly((only) => !only)}
            className={cx('self-start', flaggedOnly && 'border-ink bg-sunken')}
          >
            <Icon name="warning" className="size-3.5 text-ask" />
            Flagged only
          </Button>
        )}
      </div>

      <GridDock>
        <PlanGrid
          agents={agents}
          plan={plan}
          loads={loads}
          active={active}
          pinned={pinned !== null && hovered === null}
          onUnpin={() => setPinned(null)}
        />
      </GridDock>

      <Panel className="mt-4 overflow-hidden sm:mt-2">
        <table role="table" className="stack-table w-full border-collapse text-left sm:table-fixed">
          <caption className="sr-only">
            Rows to apply. Each shows the instruction as it will be saved, with removed wording struck through. Flagged
            rows are listed first.
          </caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-line text-[13px] text-ink-3">
              <Th className="sm:w-[2.75rem] sm:pr-0">
                <span className="sr-only">Row</span>
              </Th>
              <Th>Change</Th>
              <Th className="sm:w-[11.5rem]">Agents</Th>
              <Th className="sm:w-[14.5rem] sm:pr-4">Flags</Th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-line">
            {shown.map((row) => (
              <tr
                key={row.line}
                role="row"
                onMouseEnter={() => setHovered(row.line)}
                onMouseLeave={() => setHovered(null)}
                onClick={(event) => {
                  if (isRowClick(event)) setPinned((line) => (line === row.line ? null : row.line))
                }}
                className={cx(
                  'align-baseline transition-colors max-sm:px-4 max-sm:py-3',
                  row.risks.length > 0 && 'bg-ask-soft/50',
                  activeLine === row.line && row.risks.length === 0 && 'bg-sunken/70',
                  pinned === row.line && row.action && VERB[row.action].bar,
                )}
              >
                <td
                  role="cell"
                  title={`Row ${row.line} of the file`}
                  className="text-right text-[13px] text-ink-3 tabular-nums max-sm:hidden sm:py-3 sm:pl-4"
                >
                  {row.line}
                </td>
                <th role="rowheader" scope="row" className="font-normal sm:py-3 sm:pl-4">
                  <span className="font-medium">
                    {row.action && <Verb action={row.action} />} {row.name}
                  </span>
                  <span className="mt-1 block">
                    <WordingChange before={row.before} after={row.after} />
                  </span>
                  <span className="mt-1 block text-[13px] text-ink-3">
                    <WhenChange before={row.before} after={row.after} />
                  </span>
                </th>
                <td role="cell" className="text-[13px] text-ink-3 max-sm:mt-1.5 sm:py-3 sm:pl-4">
                  <button
                    type="button"
                    onClick={() => setPinned((line) => (line === row.line ? null : row.line))}
                    onFocus={() => setHovered(row.line)}
                    onBlur={() => setHovered(null)}
                    aria-pressed={pinned === row.line}
                    aria-label={`Row ${row.line}: show the ${count(row.counts.change, 'agent')} it changes on the grid`}
                    className="inline-flex items-center gap-2 rounded text-sm font-medium text-ink tabular-nums hover:underline"
                  >
                    {row.action && <span className={cx('size-2.5 rounded-[2px]', VERB[row.action].cell)} />}
                    {count(row.counts.change, 'agent')}
                  </button>
                  <span className="block">{row.target}</span>
                </td>
                <td role="cell" className={cx('sm:py-3 sm:pr-4 sm:pl-4', row.risks.length > 0 && 'max-sm:mt-1.5')}>
                  <RiskBadges risks={row.risks} />
                  {row.risks.length === 0 && <span className="sr-only">None</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-line-strong bg-page/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 sm:py-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0">
            {flagged > 0 && (
              <label
                htmlFor={ackId}
                data-cue={cue && !acknowledged ? 'check' : undefined}
                className="-mx-2 -my-1 flex w-fit items-center gap-2.5 rounded-md px-2 py-1"
              >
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
                  className={cx('size-4 shrink-0 accent-ink', ackMissing && 'outline-2 outline-offset-2 outline-problem')}
                />
                <span className="font-medium">I have checked the {flagged === 1 ? 'flagged row' : `${flagged} flagged rows`}</span>
              </label>
            )}
            {ackMissing && (
              <p id={`${ackId}-error`} role="alert" className="mt-1 text-[13px] text-problem">
                Tick this box to apply a batch that has flagged rows.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            <p className="text-[13px] text-ink-3 max-sm:w-full sm:mr-2">Can be undone for {UNDO_WINDOW_DAYS} days</p>
            <Button onClick={onBack} aria-label="Back to preview">
              <Icon name="arrowLeft" />
              Back
            </Button>
            <Button
              variant="primary"
              onClick={apply}
              data-cue={cue && (flagged === 0 || acknowledged) ? 'apply' : undefined}
              className="max-sm:flex-1"
            >
              Apply to {count(summary.agentsTouched, 'agent')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <th role="columnheader" scope="col" className={cx('py-2 pl-4 font-medium', className)}>
      {children}
    </th>
  )
}
