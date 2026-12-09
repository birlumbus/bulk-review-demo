import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AppliedChange, Batch } from '../domain/apply'
import { count, formatDate, formatDateTime } from '../domain/format'
import { displayValue, settingDef } from '../domain/settings'
import type { SettingKey, Shop } from '../domain/types'
import { UNDO_WINDOW_DAYS, planUndo, undoStatus, type SkipReason, type SkippedChange } from '../domain/undo'
import { ValueChange } from '../ui/change'
import { Button, Icon, Panel, Tag, cx } from '../ui/primitives'

interface RecentChangesProps {
  shops: Shop[]
  batches: Batch[]
  now: number
  onUndo: (batchId: string) => void
  onEditValue: (shopId: string, setting: SettingKey) => void
}

export function RecentChanges({ shops, batches, now, onUndo, onEditValue }: RecentChangesProps) {
  return (
    <div>
      <p className="max-w-prose text-ink-2">
        A batch can be undone for {UNDO_WINDOW_DAYS} days. Undo puts each value back to what it was before the batch,
        except values that were edited afterwards: those are skipped, so a later edit is never overwritten.
      </p>
      <p className="mt-1 max-w-prose text-sm text-ink-3">
        To see a row being skipped, open a batch, choose Edit value on one of its rows, save a different value, then
        come back and undo the batch.
      </p>

      <ul className="mt-5 space-y-4">
        {batches.map((batch) => (
          <li key={batch.id}>
            <BatchCard
              batch={batch}
              shops={shops}
              batches={batches}
              now={now}
              onUndo={() => onUndo(batch.id)}
              onEditValue={onEditValue}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function reasonText(reason: SkipReason, batches: readonly Batch[]): string {
  switch (reason.kind) {
    case 'edited-by-hand':
      return `Edited by hand on ${formatDate(reason.at)}`
    case 'changed-by-batch': {
      const other = batches.find((batch) => batch.id === reason.batchId)
      return `Changed again by ${other?.fileName ?? 'a later batch'} on ${formatDate(reason.at)}`
    }
    case 'not-this-batch':
      return 'No longer holds the value this batch saved'
  }
}

function SkippedList({ skipped, batches, verb }: { skipped: SkippedChange[]; batches: readonly Batch[]; verb: string }) {
  return (
    <ul className="mt-1.5 space-y-1">
      {skipped.map((skip) => (
        <li key={skip.line} className="flex gap-2">
          <span aria-hidden="true" className="text-ink-3">
            •
          </span>
          <span>
            <span className="font-medium">
              {skip.shopName}, {settingDef(skip.setting).phrase}
            </span>
            : {reasonText(skip.reason, batches).replace(/^./, (first) => first.toLowerCase())}. {verb}{' '}
            {skip.kept === null ? 'not set' : `at ${displayValue(skip.setting, skip.kept)}`}.
          </span>
        </li>
      ))}
    </ul>
  )
}

interface BatchCardProps {
  batch: Batch
  shops: Shop[]
  batches: Batch[]
  now: number
  onUndo: () => void
  onEditValue: (shopId: string, setting: SettingKey) => void
}

function BatchCard({ batch, shops, batches, now, onUndo, onEditValue }: BatchCardProps) {
  const id = useId()
  const status = undoStatus(batch, now)
  const plan = useMemo(() => planUndo(batch, shops), [batch, shops])
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const confirmRef = useRef<HTMLDivElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const undoButtonRef = useRef<HTMLButtonElement>(null)
  const justUndone = useRef(false)

  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  useEffect(() => {
    if (batch.undone && justUndone.current) {
      justUndone.current = false
      resultRef.current?.focus()
    }
  }, [batch.undone])

  const cancel = () => {
    setConfirming(false)
    undoButtonRef.current?.focus()
  }

  const confirm = () => {
    justUndone.current = true
    setConfirming(false)
    onUndo()
  }

  const restoreCount = plan.restore.length
  const skipCount = plan.skip.length

  return (
    <Panel className="overflow-hidden">
      <article aria-labelledby={`${id}-title`}>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 id={`${id}-title`} className="flex items-center gap-2 font-mono text-sm font-medium">
              <Icon name="file" className="text-ink-3" />
              {batch.fileName}
            </h3>
            <p className="mt-1 text-sm text-ink-2">
              Applied on {formatDateTime(batch.appliedAt)} · {count(batch.changes.length, 'change')}
            </p>
            <p className="mt-1.5">
              {status.state === 'available' && (
                <Tag tone="apply">
                  Undo available until {formatDate(status.until)}
                  <span className="font-normal">
                    {status.daysLeft <= 1 ? ' · less than a day left' : ` · ${status.daysLeft} days left`}
                  </span>
                </Tag>
              )}
              {status.state === 'expired' && (
                <Tag>
                  Undo ended on {formatDate(status.endedAt)}
                  <span className="font-normal"> · {UNDO_WINDOW_DAYS} days after it was applied</span>
                </Tag>
              )}
              {status.state === 'undone' && <Tag>Undone on {formatDate(status.at)}</Tag>}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => setOpen((shown) => !shown)}
              aria-expanded={open}
              aria-controls={`${id}-changes`}
              aria-label={`${open ? 'Hide' : 'Show'} changes in ${batch.fileName}`}
            >
              {open ? 'Hide changes' : 'Show changes'}
              <Icon name="chevron" className={cx('transition-transform', open && 'rotate-180')} />
            </Button>
            {status.state === 'available' && (
              <Button
                ref={undoButtonRef}
                size="sm"
                variant="primary"
                onClick={() => {
                  setOpen(true)
                  setConfirming(true)
                }}
                aria-label={`Undo ${batch.fileName}`}
                aria-expanded={confirming}
              >
                <Icon name="undo" />
                Undo batch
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
            className="border-t border-line bg-sunken/60 p-4"
          >
            <h4 id={`${id}-confirm`} className="font-semibold">
              Undo {batch.fileName}?
            </h4>
            {restoreCount > 0 ? (
              <p className="mt-1">
                {count(restoreCount, 'value')} will go back to what {restoreCount === 1 ? 'it was' : 'they were'} before
                this batch.
              </p>
            ) : (
              <p className="mt-1">
                Every value in this batch has been edited since it was applied, so there is nothing to put back.
              </p>
            )}
            {skipCount > 0 && (
              <div className="mt-2 text-sm">
                <p>
                  {count(skipCount, 'value')} will be skipped, because {skipCount === 1 ? 'it was' : 'they were'} edited
                  after this batch:
                </p>
                <SkippedList skipped={plan.skip} batches={batches} verb="It stays" />
              </div>
            )}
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
          <div ref={resultRef} tabIndex={-1} className="border-t border-line bg-sunken/60 p-4">
            <h4 className="font-semibold">Undone on {formatDateTime(batch.undone.at)}</h4>
            <p className="mt-1">
              {count(batch.undone.restored.length, 'value')} {batch.undone.restored.length === 1 ? 'was' : 'were'} put
              back to what {batch.undone.restored.length === 1 ? 'it was' : 'they were'} before this batch.
            </p>
            {batch.undone.skipped.length > 0 && (
              <div className="mt-2 text-sm">
                <p>
                  {count(batch.undone.skipped.length, 'value')} {batch.undone.skipped.length === 1 ? 'was' : 'were'}{' '}
                  skipped, because {batch.undone.skipped.length === 1 ? 'it was' : 'they were'} edited after this batch:
                </p>
                <SkippedList skipped={batch.undone.skipped} batches={batches} verb="It was kept" />
              </div>
            )}
          </div>
        )}

        <div id={`${id}-changes`} hidden={!open} className="border-t border-line">
          <table role="table" className="stack-table w-full border-collapse text-left">
            <caption className="sr-only">Changes in {batch.fileName}</caption>
            <thead role="rowgroup">
              <tr role="row" className="border-b border-line bg-sunken/60 text-[13px] text-ink-2">
                {['Shop', 'Setting', 'Change', batch.undone ? 'Undo result' : 'Since then'].map((heading) => (
                  <th key={heading} role="columnheader" scope="col" className="px-4 py-2 font-medium">
                    {heading}
                  </th>
                ))}
                {status.state === 'available' && (
                  <th role="columnheader" scope="col" className="px-4 py-2">
                    <span className="sr-only">Edit</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-line">
              {batch.changes.map((change) => (
                <ChangeRow
                  key={change.line}
                  change={change}
                  batch={batch}
                  batches={batches}
                  skip={(batch.undone?.skipped ?? plan.skip).find((skipped) => skipped.line === change.line)}
                  canEdit={status.state === 'available'}
                  onEditValue={onEditValue}
                />
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </Panel>
  )
}

function ChangeRow({
  change,
  batch,
  batches,
  skip,
  canEdit,
  onEditValue,
}: {
  change: AppliedChange
  batch: Batch
  batches: Batch[]
  skip: SkippedChange | undefined
  canEdit: boolean
  onEditValue: (shopId: string, setting: SettingKey) => void
}) {
  const { label, phrase } = settingDef(change.setting)
  return (
    <tr role="row" className="align-top max-sm:px-4 max-sm:py-3">
      <th role="rowheader" scope="row" className="font-medium sm:px-4 sm:py-2.5 sm:whitespace-nowrap">
        {change.shopName}
      </th>
      <td role="cell" className="text-ink-2 max-sm:text-sm sm:px-4 sm:py-2.5 sm:whitespace-nowrap">
        {label}
      </td>
      <td role="cell" className="max-sm:mt-1.5 sm:px-4 sm:py-2.5">
        <ValueChange setting={change.setting} before={change.before?.value ?? null} after={change.after} />
      </td>
      <td role="cell" className="text-sm max-sm:mt-1.5 sm:w-64 sm:px-4 sm:py-2.5 sm:leading-6">
        {batch.undone ? (
          skip ? (
            <span>
              <Tag tone="ask">Skipped</Tag>{' '}
              <span className="text-ink-2">{reasonText(skip.reason, batches)}</span>
            </span>
          ) : (
            <Tag tone="apply">Put back</Tag>
          )
        ) : skip ? (
          <span className="text-ask">
            {reasonText(skip.reason, batches)}. Now{' '}
            {skip.kept === null ? 'not set' : displayValue(change.setting, skip.kept)}.
          </span>
        ) : (
          <span className="text-ink-3">Not edited since</span>
        )}
      </td>
      {canEdit && (
        <td role="cell" className="max-sm:mt-2 sm:w-px sm:px-4 sm:py-1.5 sm:text-right">
          <Button
            size="sm"
            variant="quiet"
            onClick={() => onEditValue(change.shopId, change.setting)}
            aria-label={`Edit ${phrase} for ${change.shopName} by hand`}
            className="max-sm:-ml-3"
          >
            <Icon name="pencil" />
            Edit value
          </Button>
        </td>
      )}
    </tr>
  )
}
