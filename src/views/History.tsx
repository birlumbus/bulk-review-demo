import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Batch } from '../domain/apply'
import { count, formatDate, formatDateTime } from '../domain/format'
import type { Agent } from '../domain/types'
import { planUndo, undoStatus, type SkipReason, type SkippedChange } from '../domain/undo'
import { RiskBadges, Verb, WhenChange, WordingChange } from '../ui/change'
import { FleetGrid } from '../ui/FleetGrid'
import { KEPT_RING, LegendItem, useWave } from '../ui/grid'
import { Button, Icon, Panel, cx } from '../ui/primitives'

interface HistoryProps {
  agents: Agent[]
  batches: Batch[]
  now: number
  onUndo: (batchId: string) => void
}

export function History({ agents, batches, now, onUndo }: HistoryProps) {
  return (
    <ul className="mt-4 space-y-3">
      {batches.map((batch) => (
        <li key={batch.id}>
          <BatchCard batch={batch} agents={agents} batches={batches} now={now} onUndo={() => onUndo(batch.id)} />
        </li>
      ))}
    </ul>
  )
}

function reasonText(reason: SkipReason, batches: readonly Batch[]): string {
  switch (reason.kind) {
    case 'edited-by-hand':
      return `edited by hand on ${formatDate(reason.at)}`
    case 'changed-by-batch': {
      const other = batches.find((batch) => batch.id === reason.batchId)
      return `changed again by ${other?.fileName ?? 'a later batch'} on ${formatDate(reason.at)}`
    }
    case 'not-this-batch':
      return 'no longer as this batch saved it'
  }
}

const LIST_EACH_UP_TO = 3

/**
 * The instructions an undo leaves alone, with the reason. A few are listed one
 * by one with what stays in place. Many with the same reason are one line.
 */
function SkippedList({
  skipped,
  agents,
  batches,
  stays,
}: {
  skipped: SkippedChange[]
  agents: readonly Agent[]
  batches: readonly Batch[]
  stays: string
}) {
  const names = new Map(agents.map((agent) => [agent.id, agent.name]))
  const groups = new Map<string, SkippedChange[]>()
  for (const skip of skipped) {
    const reason = skip.reason
    const id = [skip.key, reason.kind, reason.kind === 'changed-by-batch' ? reason.batchId : '', 'at' in reason ? formatDate(reason.at) : ''].join('|')
    const group = groups.get(id)
    if (group) group.push(skip)
    else groups.set(id, [skip])
  }

  return (
    <ul className="mt-1.5 space-y-1">
      {[...groups.values()].flatMap((group) => {
        const first = group[0]!
        if (group.length > LIST_EACH_UP_TO) {
          return [
            <Bullet key={`${first.agentId}-${first.key}`}>
              <span className="font-medium">
                {first.name} at {count(group.length, 'agent')}
              </span>
              : {reasonText(first.reason, batches)}.
            </Bullet>,
          ]
        }
        return group.map((skip) => (
          <Bullet key={`${skip.agentId}-${skip.key}`}>
            <span className="font-medium">
              {names.get(skip.agentId) ?? skip.agentId}, {skip.name}
            </span>
            : {reasonText(skip.reason, batches)}. {stays} {skip.kept === null ? 'removed' : `as “${skip.kept.text}”`}.
          </Bullet>
        ))
      })}
    </ul>
  )
}

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden="true" className="text-ink-3">
        •
      </span>
      <span>{children}</span>
    </li>
  )
}

interface BatchCardProps {
  batch: Batch
  agents: Agent[]
  batches: Batch[]
  now: number
  onUndo: () => void
}

function BatchCard({ batch, agents, batches, now, onUndo }: BatchCardProps) {
  const id = useId()
  const status = undoStatus(batch, now)
  const plan = useMemo(() => planUndo(batch, agents), [batch, agents])
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [wave, startWave] = useWave()

  const confirmRef = useRef<HTMLDivElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const undoButtonRef = useRef<HTMLButtonElement>(null)
  const justUndone = useRef(false)
  const [showUndoneGrid, setShowUndoneGrid] = useState(false)

  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  useEffect(() => {
    if (batch.undone && justUndone.current) {
      justUndone.current = false
      resultRef.current?.focus()
      startWave(16, true)
    }
  }, [batch.undone, startWave])

  const cancel = () => {
    setConfirming(false)
    undoButtonRef.current?.focus()
  }

  const confirm = () => {
    justUndone.current = true
    setShowUndoneGrid(true)
    setConfirming(false)
    onUndo()
  }

  const touched = useMemo(() => new Set(batch.changes.map((change) => change.agentId)), [batch])
  const skipped = batch.undone?.skipped ?? plan.skip
  const kept = useMemo(() => new Set(skipped.map((skip) => skip.agentId)), [skipped])
  const restored = useMemo(
    () => new Set((batch.undone?.restored ?? plan.restore).map((change) => change.agentId)),
    [batch.undone, plan.restore],
  )
  const restoreCount = plan.restore.length
  const skipCount = plan.skip.length
  const sinceByLine = useMemo(() => {
    const lines = new Map<number, number>()
    for (const skip of skipped) lines.set(skip.line, (lines.get(skip.line) ?? 0) + 1)
    return lines
  }, [skipped])

  const grid = (
    <FleetGrid
      agents={agents}
      className="mt-3 shadow-none"
      dim={(agent) => !touched.has(agent.id)}
      mark={(agent) => kept.has(agent.id) && KEPT_RING}
      wave={wave}
      pops={(agent) => restored.has(agent.id)}
      legend={
        kept.size > 0 && (
          <LegendItem swatch={cx('bg-load-2', KEPT_RING)}>
            {kept.size} changed since, {batch.undone ? 'kept' : 'will be kept'}
          </LegendItem>
        )
      }
      note={(agent) =>
        !touched.has(agent.id)
          ? 'Not changed by this batch'
          : kept.has(agent.id)
            ? `Changed since. ${batch.undone ? 'Kept' : 'Keeps'} its newer wording.`
            : batch.undone
              ? 'Put back'
              : 'Will go back'
      }
    />
  )

  return (
    <Panel className="overflow-hidden">
      <article aria-labelledby={`${id}-title`}>
        <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 sm:flex sm:items-baseline sm:gap-4">
            <h3 id={`${id}-title`} className="font-mono text-[13px] font-medium sm:w-52">
              {batch.fileName}
            </h3>
            <p className="text-[13px] text-ink-3">
              {formatDateTime(batch.appliedAt)} · {count(batch.rows.length, 'row')} · {count(touched.size, 'agent')} ·{' '}
              {status.state === 'available' && <span className="text-ink-2">Undo until {formatDate(status.until)}</span>}
              {status.state === 'expired' && `Undo ended on ${formatDate(status.endedAt)}`}
              {status.state === 'undone' && `Undone on ${formatDate(status.at)}`}
            </p>
          </div>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => setOpen((shown) => !shown)}
              aria-expanded={open}
              aria-controls={`${id}-changes`}
              aria-label={`${open ? 'Hide' : 'Show'} changes in ${batch.fileName}`}
            >
              Changes
              <Icon name="chevron" className={cx('size-3.5 transition-transform', open && 'rotate-180')} />
            </Button>
            {status.state === 'available' && (
              <Button
                ref={undoButtonRef}
                size="sm"
                onClick={() => setConfirming(true)}
                aria-label={`Undo ${batch.fileName}`}
                aria-expanded={confirming}
              >
                <Icon name="undo" className="size-3.5" />
                Undo
              </Button>
            )}
          </div>
        </div>

        {confirming && status.state === 'available' && (
          <div
            ref={confirmRef}
            tabIndex={-1}
            role="group"
            aria-labelledby={`${id}-confirm`}
            className="border-t border-line bg-sunken/60 px-4 py-3"
          >
            <h4 id={`${id}-confirm`} className="font-semibold">
              Undo {batch.fileName}?
            </h4>
            {restoreCount > 0 ? (
              <p className="mt-1">
                {count(restoreCount, 'instruction')} on {count(new Set(plan.restore.map((change) => change.agentId)).size, 'agent')} will go
                back to what {restoreCount === 1 ? 'it was' : 'they were'} before this batch.
              </p>
            ) : (
              <p className="mt-1">Everything this batch changed has been changed again since, so there is nothing to put back.</p>
            )}
            {skipCount > 0 && (
              <div className="mt-2">
                <p>
                  {count(skipCount, 'instruction')} will be skipped, because {skipCount === 1 ? 'it was' : 'they were'} changed after this
                  batch:
                </p>
                <SkippedList skipped={plan.skip} agents={agents} batches={batches} stays="It stays" />
              </div>
            )}
            {grid}
            <div className="mt-3 flex gap-2">
              {restoreCount > 0 && (
                <Button variant="primary" onClick={confirm}>
                  Undo {count(restoreCount, 'change')}
                </Button>
              )}
              <Button onClick={cancel}>{restoreCount > 0 ? 'Cancel' : 'Close'}</Button>
            </div>
          </div>
        )}

        {batch.undone && (
          <div ref={resultRef} tabIndex={-1} className="border-t border-line bg-sunken/60 px-4 py-3">
            <h4 className="font-semibold">Undone on {formatDateTime(batch.undone.at)}</h4>
            <p className="mt-1">
              {count(batch.undone.restored.length, 'instruction')} {batch.undone.restored.length === 1 ? 'was' : 'were'} put back to what{' '}
              {batch.undone.restored.length === 1 ? 'it was' : 'they were'} before this batch.
            </p>
            {batch.undone.skipped.length > 0 && (
              <div className="mt-2">
                <p>
                  {count(batch.undone.skipped.length, 'instruction')} {batch.undone.skipped.length === 1 ? 'was' : 'were'} skipped, because{' '}
                  {batch.undone.skipped.length === 1 ? 'it was' : 'they were'} changed after this batch:
                </p>
                <SkippedList skipped={batch.undone.skipped} agents={agents} batches={batches} stays="It was kept" />
              </div>
            )}
            {showUndoneGrid && grid}
          </div>
        )}

        <div id={`${id}-changes`} hidden={!open} className="border-t border-line">
          <ul aria-label={`Changes in ${batch.fileName}`} className="divide-y divide-line">
            {batch.rows.map((row) => {
              const since = sinceByLine.get(row.line) ?? 0
              return (
                <li
                  key={row.line}
                  className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[1.25rem_4rem_minmax(0,1fr)_11rem] sm:items-baseline"
                >
                  <span title={`Row ${row.line} of the file`} className="text-[13px] text-ink-3 tabular-nums max-sm:hidden sm:text-right">
                    {row.line}
                  </span>
                  <Verb action={row.action} />
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">{row.name}</p>
                    <p>
                      <WordingChange before={row.before} after={row.after} />
                    </p>
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-ink-3">
                      <WhenChange before={row.before} after={row.after} />
                      <RiskBadges risks={row.risks} applied />
                    </p>
                  </div>
                  <p className="text-[13px] text-ink-3 sm:text-right">
                    <span className="block text-sm font-medium text-ink tabular-nums">{count(row.agents, 'agent')}</span>
                    <span className="block">{row.target}</span>
                    {since > 0 && (
                      <span className="block text-ask">
                        {since} {batch.undone ? 'kept, changed since' : 'changed since'}
                      </span>
                    )}
                  </p>
                </li>
              )
            })}
          </ul>
        </div>
      </article>
    </Panel>
  )
}
