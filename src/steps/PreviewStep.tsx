import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { ChangeFile } from '../domain/csv'
import { count } from '../domain/format'
import { OUTCOMES, type Fix, type Outcome, type PlanSummary, type PlannedRow } from '../domain/plan'
import { checkValue, settingDef } from '../domain/settings'
import { OUTCOME_META, OutcomeChip, RiskBadges, ValueChange } from '../ui/change'
import { Button, Icon, Panel, Tag, cx } from '../ui/primitives'

interface PreviewStepProps {
  file: ChangeFile
  preparedBy: string | null
  plan: PlannedRow[]
  summary: PlanSummary
  onFix: (line: number, fix: Fix) => void
  onResetFix: (line: number) => void
  onExclude: (lines: number[]) => void
  onUseRow: (line: number, otherLines: number[]) => void
  onInclude: (line: number) => void
  onBack: () => void
  onContinue: () => void
}

export function PreviewStep({
  file,
  preparedBy,
  plan,
  summary,
  onFix,
  onResetFix,
  onExclude,
  onUseRow,
  onInclude,
  onBack,
  onContinue,
}: PreviewStepProps) {
  const [showSame, setShowSame] = useState(false)

  // When a row moves to another group, the control that had focus goes with
  // it. Send focus to the heading of the group the person was working in.
  const focusFallback = useRef<Outcome | null>(null)
  useEffect(() => {
    const group = focusFallback.current
    focusFallback.current = null
    if (group && (!document.activeElement || document.activeElement === document.body)) {
      document.getElementById(`group-${group}`)?.focus()
    }
  })
  const from = (group: Outcome, act: () => void) => () => {
    focusFallback.current = group
    act()
  }

  const ready = summary.changes.length
  const waiting = summary.counts['needs-input']

  return (
    <div>
      <p className="text-ink-2">
        <span className="font-mono text-sm font-medium text-ink">{file.name}</span>
        <span className="text-ink-3">
          {' '}
          · {count(file.rows.length, 'row')}
          {preparedBy ? ` · ${preparedBy}` : ''}
        </span>
      </p>
      <p className="mt-1 max-w-prose text-ink-2">
        Nothing has been saved yet. Each row of the file is filed under what it would do.
      </p>

      <nav aria-label="Row groups" className="mt-4">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {OUTCOMES.map((outcome) => {
            const meta = OUTCOME_META[outcome]
            return (
              <li key={outcome}>
                <a
                  href={`#group-${outcome}`}
                  onClick={(event) => {
                    event.preventDefault()
                    if (outcome === 'no-change') setShowSame(true)
                    const heading = document.getElementById(`group-${outcome}`)
                    heading?.scrollIntoView({ block: 'start' })
                    heading?.focus({ preventScroll: true })
                  }}
                  className="relative block overflow-hidden rounded-xl border border-line bg-surface px-3.5 pt-3.5 pb-3 hover:border-line-strong"
                >
                  <span className={cx('absolute inset-x-0 top-0 h-[3px]', meta.bar)} aria-hidden="true" />
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-2xl leading-none font-semibold tabular-nums">{summary.counts[outcome]}</span>
                    <OutcomeChip outcome={outcome} />
                  </span>
                  <span className="mt-1.5 block text-sm text-ink-2">{meta.label}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="mt-5 space-y-5">
        {OUTCOMES.map((outcome) => {
          const rows = plan.filter((row) => row.outcome === outcome)
          const collapsed = outcome === 'no-change' && !showSame && rows.length > 0
          return (
            <Group
              key={outcome}
              outcome={outcome}
              rows={rows}
              collapsed={collapsed}
              onToggle={outcome === 'no-change' && rows.length > 0 ? () => setShowSame((shown) => !shown) : undefined}
            >
              {rows.map((row) => (
                <RowItem
                  key={row.line}
                  row={row}
                  onFix={(fix) => from(outcome, () => onFix(row.line, fix))()}
                  onResetFix={from(outcome, () => onResetFix(row.line))}
                  onExclude={from(outcome, () => onExclude([row.line]))}
                  onInclude={from(outcome, () => onInclude(row.line))}
                  onUseRow={(others) => from(outcome, () => onUseRow(row.line, others))()}
                />
              ))}
            </Group>
          )
        })}
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 sm:py-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <p className="text-[13px] leading-5 text-ink-2 sm:text-sm">
            <span className="font-medium text-ink">{count(ready, 'change')} ready to confirm.</span>{' '}
            {waiting > 0 && (
              <span>
                {count(waiting, 'row')} still {waiting === 1 ? 'needs' : 'need'} input and will be left out.
              </span>
            )}
          </p>
          <div className="flex gap-2">
            <Button onClick={onBack} aria-label="Choose another file">
              <Icon name="arrowLeft" />
              <span className="sm:hidden">Back</span>
              <span className="max-sm:hidden">Choose another file</span>
            </Button>
            <Button
              variant="primary"
              onClick={onContinue}
              disabled={ready === 0}
              aria-describedby={ready === 0 ? 'nothing-ready' : undefined}
              className="max-sm:flex-1"
            >
              Continue
              <Icon name="arrowRight" />
            </Button>
          </div>
        </div>
        {ready === 0 && (
          <p id="nothing-ready" className="mt-2 text-sm text-ink-3">
            There is nothing to confirm until at least one row will apply.
          </p>
        )}
      </div>
    </div>
  )
}

function Group({
  outcome,
  rows,
  collapsed,
  onToggle,
  children,
}: {
  outcome: Outcome
  rows: PlannedRow[]
  collapsed: boolean
  onToggle?: () => void
  children: ReactNode
}) {
  const meta = OUTCOME_META[outcome]
  const listId = useId()
  const active = rows.filter((row) => !row.excluded).length
  const excluded = rows.length - active

  return (
    <section aria-labelledby={`group-${outcome}`}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <OutcomeChip outcome={outcome} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <h3 id={`group-${outcome}`} tabIndex={-1} className="scroll-mt-4 text-base font-semibold">
            {meta.label}
            <span className="ml-2 font-normal text-ink-3 tabular-nums">
              <span className="sr-only">, </span>
              {count(active, 'row')}
              {excluded > 0 && `, ${excluded} excluded`}
            </span>
          </h3>
          <p className="max-w-prose text-sm text-ink-2">{rows.length === 0 ? meta.empty : meta.blurb}</p>
        </div>
        {onToggle && (
          <Button size="sm" variant="quiet" onClick={onToggle} aria-expanded={!collapsed} aria-controls={listId}>
            {collapsed ? 'Show rows' : 'Hide rows'}
            <Icon name="chevron" className={cx('transition-transform', !collapsed && 'rotate-180')} />
          </Button>
        )}
      </div>
      {rows.length > 0 && (
        <Panel className={cx('mt-2.5 overflow-hidden', collapsed && 'hidden')}>
          <ul id={listId} className="divide-y divide-line">
            {children}
          </ul>
        </Panel>
      )}
    </section>
  )
}

interface RowItemProps {
  row: PlannedRow
  onFix: (fix: Fix) => void
  onResetFix: () => void
  onExclude: () => void
  onInclude: () => void
  onUseRow: (otherLines: number[]) => void
}

function RowItem({ row, onFix, onResetFix, onExclude, onInclude, onUseRow }: RowItemProps) {
  const settingLabel = row.setting ? settingDef(row.setting).label : row.raw.setting || 'No setting'
  const rawShop = row.need?.kind === 'shop' ? `“${row.raw.shop}”` : row.raw.shop
  const shopLabel = row.shop?.name ?? (rawShop || 'No shop')
  const canExclude = row.outcome === 'will-apply' || row.outcome === 'needs-input'

  return (
    <li
      id={`row-${row.line}`}
      className={cx(
        'grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[3.25rem_minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-start',
        row.excluded && 'bg-sunken/70',
      )}
    >
      <div className="flex items-baseline gap-x-2 sm:contents">
        <span className="order-last ml-auto text-[13px] text-ink-3 tabular-nums sm:order-none sm:ml-0 sm:leading-6">
          Row {row.line}
        </span>
        <span className={cx('min-w-0', row.excluded && 'opacity-60')}>
          <span className="block font-medium">{shopLabel}</span>
          <span className="block text-sm text-ink-2">{settingLabel}</span>
        </span>
      </div>

      <div className={cx('min-w-0 space-y-1.5', row.excluded && 'opacity-60')}>
        <RowDetail row={row} onFix={onFix} onUseRow={onUseRow} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {row.excluded && <Tag>Excluded</Tag>}
        {row.fixed && !row.excluded && (
          <Button size="sm" variant="quiet" onClick={onResetFix} aria-label={`Change your answer for row ${row.line}`}>
            Change answer
          </Button>
        )}
        {canExclude &&
          (row.excluded ? (
            <Button size="sm" onClick={onInclude} aria-label={`Include row ${row.line} again`}>
              Include
            </Button>
          ) : (
            <Button size="sm" onClick={onExclude} aria-label={`Exclude row ${row.line}`}>
              Exclude
            </Button>
          ))}
      </div>
    </li>
  )
}

function RowDetail({ row, onFix, onUseRow }: Pick<RowItemProps, 'row' | 'onFix' | 'onUseRow'>) {
  const note = row.raw.note ? <p className="text-[13px] text-ink-3">Note in the file: {row.raw.note}</p> : null

  if (row.outcome === 'problem') {
    const raw = [row.raw.shop, row.raw.setting, row.raw.action, row.raw.value].join(', ')
    return (
      <>
        <p>{row.message}</p>
        <p className="font-mono text-[13px] break-words text-ink-3">
          <span className="sr-only">The row reads: </span>
          {raw}
        </p>
      </>
    )
  }

  if (row.outcome === 'no-change') return <p className="text-ink-2">{row.message}</p>

  if (row.outcome === 'will-apply' && row.setting && row.before !== undefined && row.after !== undefined) {
    return (
      <>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <ValueChange setting={row.setting} before={row.before} after={row.after} />
          <RiskBadges risks={row.risks} />
          {row.fixed && <Tag tone="apply">Answered by you</Tag>}
        </p>
        {note}
      </>
    )
  }

  return (
    <>
      <p>{row.message}</p>
      {note}
      {!row.excluded && row.need?.kind === 'value' && row.setting && row.shop && (
        <ValueForm row={row} onSave={(value) => onFix({ value })} />
      )}
      {!row.excluded && row.need?.kind === 'shop' && (
        <ShopForm row={row} candidates={row.need.candidates} onSave={(shopId) => onFix({ shopId })} />
      )}
      {!row.excluded && row.need?.kind === 'conflict' && row.setting && row.after !== undefined && (
        <ConflictChoice row={row} otherLines={row.need.otherLines} onUseRow={onUseRow} />
      )}
    </>
  )
}

const FIELD =
  'h-10 w-full min-w-0 rounded-lg border border-field bg-surface px-3 text-base text-ink placeholder:text-ink-3 sm:text-[15px]'

function ValueForm({ row, onSave }: { row: PlannedRow; onSave: (value: string) => void }) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const def = settingDef(row.setting!)
  const invalid = row.need?.kind === 'value' && row.need.why === 'invalid'
  const [value, setValue] = useState(invalid ? row.raw.value : def.kind === 'toggle' ? 'on' : '')
  const [error, setError] = useState<string | null>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const checked = checkValue(def.key, value)
    if (!checked.ok) {
      setError(checked.message)
      inputRef.current?.focus()
      return
    }
    onSave(value)
  }

  const describedBy = cx(`${id}-hint`, error && `${id}-error`)

  return (
    <form onSubmit={submit} noValidate className="max-w-md pt-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {def.label} for {row.shop?.name}
      </label>
      <div className="mt-1 flex gap-2">
        {def.kind === 'toggle' ? (
          <select
            id={id}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-describedby={describedBy}
            className={FIELD}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        ) : (
          <input
            id={id}
            ref={inputRef}
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
              setError(null)
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            className={cx(FIELD, error && 'border-problem')}
          />
        )}
        <Button type="submit" variant="primary" aria-label={`Use this value for row ${row.line}`}>
          Use value
        </Button>
      </div>
      <p id={`${id}-hint`} className="mt-1 text-[13px] text-ink-3">
        {def.hint}
      </p>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-problem">
          {error}
        </p>
      )}
    </form>
  )
}

function ShopForm({
  row,
  candidates,
  onSave,
}: {
  row: PlannedRow
  candidates: { id: string; name: string }[]
  onSave: (shopId: string) => void
}) {
  const name = useId()
  const [picked, setPicked] = useState<string | null>(candidates.length === 1 ? (candidates[0]?.id ?? null) : null)
  const [error, setError] = useState(false)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!picked) {
      setError(true)
      return
    }
    onSave(picked)
  }

  return (
    <form onSubmit={submit} noValidate className="pt-1">
      <fieldset aria-describedby={error ? `${name}-error` : undefined}>
        <legend className="text-sm font-medium">Which shop is row {row.line} for?</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {candidates.map((candidate) => (
            <label
              key={candidate.id}
              className="flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 has-checked:border-ink has-checked:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
            >
              <input
                type="radio"
                name={name}
                value={candidate.id}
                checked={picked === candidate.id}
                onChange={() => {
                  setPicked(candidate.id)
                  setError(false)
                }}
                className="size-4 accent-ink outline-none"
              />
              {candidate.name}
            </label>
          ))}
          <Button type="submit" variant="primary" aria-label={`Use this shop for row ${row.line}`}>
            Use shop
          </Button>
        </div>
      </fieldset>
      {error && (
        <p id={`${name}-error`} role="alert" className="mt-1 text-sm text-problem">
          Pick a shop first.
        </p>
      )}
    </form>
  )
}

function ConflictChoice({
  row,
  otherLines,
  onUseRow,
}: {
  row: PlannedRow
  otherLines: number[]
  onUseRow: (otherLines: number[]) => void
}) {
  const others = otherLines.length === 1 ? `row ${otherLines[0]}` : `rows ${otherLines.join(', ')}`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
      <span className="text-sm text-ink-2">
        This row: <ValueChange setting={row.setting!} before={row.before ?? null} after={row.after ?? null} />
      </span>
      <Button
        size="sm"
        variant="primary"
        onClick={() => onUseRow(otherLines)}
        aria-label={`Use row ${row.line} and exclude ${others}`}
      >
        Use this row
      </Button>
    </div>
  )
}
