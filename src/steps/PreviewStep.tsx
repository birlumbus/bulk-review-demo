import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import type { ChangeFile } from '../domain/csv'
import { count } from '../domain/format'
import { TEXT_HINT, WHEN_HINT, checkText, checkWhen, looseKey } from '../domain/instructions'
import {
  OUTCOMES,
  projectLoads,
  untouchedText,
  type Candidate,
  type Fix,
  type Outcome,
  type PlanSummary,
  type PlannedRow,
  type Variant,
} from '../domain/plan'
import type { Agent } from '../domain/types'
import { OUTCOME_META, OutcomeDot, RiskBadges, Verb, WhenChange, WordingChange } from '../ui/change'
import { GridDock } from '../ui/GridDock'
import { VERB } from '../ui/grid'
import { Button, Icon, Panel, Tag, cx, isRowClick } from '../ui/primitives'
import { PlanGrid } from './PlanGrid'

interface PreviewStepProps {
  agents: readonly Agent[]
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
  /** On a first visit, what glows: a row to point at or tap, then Continue. */
  cue: 'row' | 'continue' | null
  onCueFollowed: () => void
}

/** Where a row is: on screen, or out of view below the action bar or above the pinned grid. */
type Fold = { where: 'on' } | { where: 'below' } | { where: 'above'; top: number; left: number; width: number }

const ON_SCREEN: Fold = { where: 'on' }
/** How much of the row has to be out of view before its edge is drawn at the fold instead: the height of that edge. */
const EDGE = 14

function useFold(id: string | null, bar: RefObject<HTMLElement | null>): Fold {
  const [fold, setFold] = useState<Fold>(ON_SCREEN)
  useLayoutEffect(() => {
    if (!id) {
      setFold(ON_SCREEN)
      return
    }
    const check = () => {
      const rect = document.getElementById(id)?.getBoundingClientRect()
      let next: Fold = ON_SCREEN
      // A row with no size has no layout to measure, so it is taken as on screen.
      if (rect && (rect.width > 0 || rect.height > 0)) {
        const pinned = Math.max(0, (Number.parseFloat(document.documentElement.style.scrollPaddingTop) || 0) - 12)
        const barTop = bar.current?.getBoundingClientRect().top ?? window.innerHeight
        if (rect.top > barTop - EDGE) next = { where: 'below' }
        else if (rect.bottom < pinned + EDGE) next = { where: 'above', top: pinned, left: rect.left, width: rect.width }
      }
      setFold((previous) =>
        previous.where === next.where &&
        (previous.where !== 'above' ||
          next.where !== 'above' ||
          (previous.top === next.top && previous.left === next.left && previous.width === next.width))
          ? previous
          : next,
      )
    }
    check()
    // Once more after the page has settled: the pinned grid reports its height in an effect.
    const settled = window.setTimeout(check, 0)
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      window.clearTimeout(settled)
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [id, bar])
  return fold
}

export function PreviewStep({
  agents,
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
  cue,
  onCueFollowed,
}: PreviewStepProps) {
  const [showSame, setShowSame] = useState(false)
  // The grid shows one row's agents while the pointer or focus is on that row, or after the row is pinned.
  const [hovered, setHovered] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)
  const [spot, setSpot] = useState<{ line: number; agents: ReadonlySet<string> } | null>(null)
  // Pointing at an agent on the grid fades the rows that don't change it.
  const [pointed, setPointed] = useState<string | null>(null)

  const loads = useMemo(() => projectLoads(agents, plan), [agents, plan])
  const activeLine = spot?.line ?? hovered ?? pinned
  const active = plan.find((row) => row.line === activeLine) ?? null

  // When a row moves to another group, the control that had focus goes with
  // it. Send focus to the heading of the group the person was working in.
  const focusFallback = useRef<Outcome | null>(null)
  useEffect(() => {
    const group = focusFallback.current
    focusFallback.current = null
    if (group && (!document.activeElement || document.activeElement === document.body)) {
      // A group with no rows left is not shown, so fall back to the page heading.
      ;(document.getElementById(`group-${group}`) ?? document.getElementById('page-heading'))?.focus()
    }
  })
  const from = (group: Outcome, act: () => void) => () => {
    focusFallback.current = group
    setHovered(null)
    setSpot(null)
    act()
  }

  const ready = summary.rows.length
  const waiting = summary.counts['needs-input']

  // The row a first visit is led to: the first that will apply and changes agents.
  // While it is out of view, the edge of its outline shows at the fold on that side.
  const bar = useRef<HTMLDivElement>(null)
  const cueRow = useMemo(
    () =>
      plan.find((row) => !row.excluded && row.outcome === 'will-apply' && row.counts.change > 0) ??
      plan.find((row) => !row.excluded && row.counts.change > 0) ??
      null,
    [plan],
  )
  const fold = useFold(cue === 'row' && cueRow ? `row-${cueRow.line}` : null, bar)
  const cueEdge = cue === 'row' && cueRow && fold.where !== 'on' ? fold : null
  const cueContinue = ready > 0 && (cue === 'continue' || (cue === 'row' && !cueRow))
  const showCueRow = () => {
    const smooth = typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(`row-${cueRow?.line}`)?.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }
  // A row's agents staying on the grid for a moment, from pointing at it or pinning it, is that step
  // followed. The moment is long enough to look up at the grid before the glow moves on.
  const shownLine = hovered ?? pinned
  const following = cue === 'row' && plan.some((row) => row.line === shownLine && row.counts.change > 0)
  useEffect(() => {
    if (!following) return
    const timer = window.setTimeout(onCueFollowed, 800)
    return () => window.clearTimeout(timer)
  }, [following, onCueFollowed])

  return (
    <div>
      <p className="text-[13px] text-ink-3">
        <span className="font-mono font-medium text-ink">{file.name}</span> · {count(file.rows.length, 'row')} ·{' '}
        {count(agents.length, 'agent')}
        {preparedBy ? ` · ${preparedBy}` : ''}
      </p>

      {/* The grid stays in view while the rows scroll. */}
      <GridDock>
        <PlanGrid
          agents={agents}
          plan={plan}
          loads={loads}
          active={active}
          pinned={pinned !== null && hovered === null && spot === null}
          onUnpin={() => setPinned(null)}
          spot={spot?.agents}
          onPoint={(agent) => setPointed(agent?.id ?? null)}
        />
      </GridDock>

      <nav aria-label="Row groups" className="mt-5 sm:mt-2">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {OUTCOMES.map((outcome) => {
            const total = summary.counts[outcome]
            const content = (
              <>
                <OutcomeDot outcome={outcome} />
                <span className="font-semibold tabular-nums">{total}</span>
                <span className="text-ink-2">{OUTCOME_META[outcome].label}</span>
              </>
            )
            return (
              <li key={outcome}>
                {total > 0 ? (
                  <a
                    href={`#group-${outcome}`}
                    onClick={(event) => {
                      event.preventDefault()
                      if (outcome === 'no-change') setShowSame(true)
                      const heading = document.getElementById(`group-${outcome}`)
                      heading?.scrollIntoView({ block: 'start' })
                      heading?.focus({ preventScroll: true })
                    }}
                    className="inline-flex items-center gap-2 rounded hover:underline"
                  >
                    {content}
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-2 opacity-50">{content}</span>
                )}
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="mt-5 space-y-6">
        {OUTCOMES.map((outcome) => {
          const rows = plan.filter((row) => row.outcome === outcome)
          if (rows.length === 0) return null
          const collapsed = outcome === 'no-change' && !showSame
          return (
            <Group
              key={outcome}
              outcome={outcome}
              rows={rows}
              collapsed={collapsed}
              onToggle={outcome === 'no-change' ? () => setShowSame((shown) => !shown) : undefined}
            >
              {rows.map((row) => {
                const effect = pointed ? row.effects.find((each) => each.agentId === pointed) : undefined
                return (
                  <RowItem
                    key={row.line}
                    row={row}
                    active={activeLine === row.line}
                    pinned={pinned === row.line}
                    cue={cue === 'row' && cueRow?.line === row.line && fold.where === 'on' && activeLine !== row.line}
                    dim={pointed !== null && effect?.kind !== 'change' && effect?.kind !== 'ask'}
                    onHover={(on) => setHovered(on ? row.line : null)}
                    onPin={() => setPinned((line) => (line === row.line ? null : row.line))}
                    onSpot={(ids) => setSpot(ids ? { line: row.line, agents: new Set(ids) } : null)}
                    onFix={(fix) => from(outcome, () => onFix(row.line, fix))()}
                    onResetFix={from(outcome, () => onResetFix(row.line))}
                    onExclude={from(outcome, () => onExclude([row.line]))}
                    onInclude={from(outcome, () => onInclude(row.line))}
                    onUseRow={(others) => from(outcome, () => onUseRow(row.line, others))()}
                  />
                )
              })}
            </Group>
          )
        })}
      </div>

      {cueEdge?.where === 'above' && (
        <div
          aria-hidden="true"
          data-cue="row"
          data-cue-edge="above"
          onClick={showCueRow}
          style={{ top: cueEdge.top, left: cueEdge.left, width: cueEdge.width }}
        />
      )}

      <div
        ref={bar}
        className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-line-strong bg-page/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 sm:py-3"
      >
        {cueEdge?.where === 'below' && (
          <div aria-hidden="true" data-cue="row" data-cue-edge="below" onClick={showCueRow} className="inset-x-4 sm:inset-x-6" />
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <p className="text-[13px] text-ink-2">
            <span className="font-medium text-ink">
              {count(ready, 'row')} ready to confirm
              {ready > 0 ? `, changing ${count(summary.agentsTouched, 'agent')}.` : '.'}
            </span>{' '}
            {waiting > 0 && (
              <span>
                {count(waiting, 'row')} still {waiting === 1 ? 'needs' : 'need'} input and will be left out.
              </span>
            )}
          </p>
          <div className="flex gap-2">
            <Button onClick={onBack} aria-label="Choose another file">
              <Icon name="arrowLeft" />
              Back
            </Button>
            <Button
              variant="primary"
              onClick={onContinue}
              data-cue={cueContinue ? 'continue' : undefined}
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
          <p id="nothing-ready" className="mt-2 text-[13px] text-ink-3">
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
      <div className="flex min-h-7 items-center gap-2">
        <OutcomeDot outcome={outcome} />
        <h3
          id={`group-${outcome}`}
          tabIndex={-1}
          className="font-semibold"
        >
          {meta.label}
          <span className="ml-1.5 font-normal text-ink-3 tabular-nums">
            <span className="sr-only">, </span>
            {active}
            <span className="sr-only"> {active === 1 ? 'row' : 'rows'}</span>
            {excluded > 0 && ` · ${excluded} excluded`}
          </span>
        </h3>
        {onToggle && (
          <Button
            size="sm"
            variant="quiet"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-controls={listId}
            aria-label={collapsed ? 'Show rows' : 'Hide rows'}
            className="ml-auto"
          >
            {collapsed ? 'Show' : 'Hide'}
            <Icon name="chevron" className={cx('size-3.5 transition-transform', !collapsed && 'rotate-180')} />
          </Button>
        )}
      </div>
      {/* The rows round their own corners, so a glowing row is not cut off by the panel. */}
      <Panel className={cx('mt-2', collapsed && 'hidden')}>
        <ul id={listId} className="divide-y divide-line">
          {children}
        </ul>
      </Panel>
    </section>
  )
}

interface RowItemProps {
  row: PlannedRow
  active: boolean
  pinned: boolean
  /** True when this is the row a first visit is led to. */
  cue: boolean
  dim: boolean
  onHover: (on: boolean) => void
  onPin: () => void
  onSpot: (agentIds: string[] | null) => void
  onFix: (fix: Fix) => void
  onResetFix: () => void
  onExclude: () => void
  onInclude: () => void
  onUseRow: (otherLines: number[]) => void
}

function RowItem({ row, active, pinned, cue, dim, onHover, onPin, onSpot, onFix, onResetFix, onExclude, onInclude, onUseRow }: RowItemProps) {
  const canExclude = row.outcome === 'will-apply' || row.outcome === 'needs-input'
  // A row that changes agents can be clicked or tapped anywhere to keep them shown on the grid.
  const canPin = row.counts.change > 0 && row.action !== undefined
  const faded = row.excluded && 'opacity-60'

  return (
    <li
      id={`row-${row.line}`}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onClick={canPin ? (event) => isRowClick(event) && onPin() : undefined}
      data-cue={cue ? 'row' : undefined}
      className={cx(
        'grid gap-x-4 gap-y-1.5 px-4 py-3 transition-[opacity,background-color] first:rounded-t-[7px] last:rounded-b-[7px] sm:grid-cols-[1.25rem_5.75rem_minmax(0,1fr)_10.5rem_7rem] sm:items-baseline',
        (active || row.excluded) && 'bg-sunken/70',
        pinned && row.action && VERB[row.action].bar,
        dim && 'opacity-40',
      )}
    >
      <span title={`Row ${row.line} of the file`} className="text-[13px] text-ink-3 tabular-nums max-sm:hidden sm:text-right">
        <span className="sr-only">Row </span>
        {row.line}
      </span>
      <span className={cx(faded)}>
        {row.action ? <Verb action={row.action} /> : <span className="text-ink-3">{row.raw.action || '—'}</span>}
      </span>

      <div className={cx('min-w-0 space-y-1', faded)}>
        <RowDetail row={row} onFix={onFix} onUseRow={onUseRow} onSpot={onSpot} />
      </div>

      <RowAgents row={row} pinned={pinned} onPin={onPin} onHover={onHover} className={cx(faded)} />

      <div className={cx('flex flex-wrap items-center gap-1 sm:flex-col sm:items-end sm:gap-0', !row.excluded && 'max-sm:-ml-2.5')}>
        {row.excluded && <Tag>Excluded</Tag>}
        {row.fixed && !row.excluded && (
          <Button size="sm" variant="quiet" onClick={onResetFix} aria-label={`Change your answer for row ${row.line}`}>
            Change answer
          </Button>
        )}
        {canExclude &&
          (row.excluded ? (
            <Button size="sm" variant="quiet" onClick={onInclude} aria-label={`Include row ${row.line} again`}>
              Include
            </Button>
          ) : (
            <Button size="sm" variant="quiet" onClick={onExclude} aria-label={`Exclude row ${row.line}`}>
              Exclude
            </Button>
          ))}
      </div>
    </li>
  )
}

/** Who a row is for and how many agents it changes. The count is a button that keeps those agents shown on the grid. */
function RowAgents({
  row,
  pinned,
  onPin,
  onHover,
  className,
}: {
  row: PlannedRow
  pinned: boolean
  onPin: () => void
  onHover: (on: boolean) => void
  className?: string
}) {
  if (row.effects.length === 0) {
    return <p className={cx('text-[13px] text-ink-3 sm:text-right', className)}>{row.outcome === 'problem' ? '' : row.raw.agents}</p>
  }
  const changes = row.counts.change
  const untouched = untouchedText(row.counts)
  return (
    <div className={cx('text-[13px] text-ink-3 sm:text-right', className)}>
      {changes > 0 && row.action && (
        <button
          type="button"
          onClick={onPin}
          onFocus={() => onHover(true)}
          onBlur={() => onHover(false)}
          aria-pressed={pinned}
          aria-label={`Row ${row.line}: show the ${count(changes, 'agent')} it changes on the grid`}
          className="inline-flex items-center gap-2 rounded text-sm font-medium text-ink tabular-nums hover:underline"
        >
          {!row.excluded && <span className={cx('size-2.5 rounded-[2px]', VERB[row.action].cell)} />}
          {count(changes, 'agent')}
        </button>
      )}
      <span className="block">{row.target}</span>
      {untouched && <span className="block">{untouched}</span>}
      {row.counts.ask > 0 && <span className="block text-ask">{row.counts.ask} to answer</span>}
    </div>
  )
}

function RowDetail({ row, onFix, onUseRow, onSpot }: Pick<RowItemProps, 'row' | 'onFix' | 'onUseRow' | 'onSpot'>) {
  const name = row.name ?? row.raw.instruction
  const title = name ? <p className="font-medium">{name}</p> : null

  if (row.outcome === 'problem') {
    const raw = [row.raw.action, row.raw.instruction, row.raw.text, row.raw.when, row.raw.agents].filter(Boolean).join(', ')
    return (
      <>
        {title}
        <p>{row.message}</p>
        <p className="font-mono text-[13px] break-words text-ink-3">
          <span className="sr-only">The row reads: </span>
          {raw}
        </p>
      </>
    )
  }

  if (row.outcome === 'no-change') {
    return (
      <>
        {title}
        <p className="text-ink-2">{row.message}</p>
      </>
    )
  }

  const change = (row.before || row.after) && (
    <>
      <p>
        <WordingChange before={row.before} after={row.after} />
      </p>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-ink-3">
        <WhenChange before={row.before} after={row.after} />
        <RiskBadges risks={row.risks} />
        {row.raw.note && <span>Note: {row.raw.note}</span>}
      </p>
    </>
  )

  if (row.outcome === 'will-apply') {
    return (
      <>
        {title}
        {change}
      </>
    )
  }

  return (
    <>
      {title}
      {change}
      <p className="font-medium text-ask">{row.message}</p>
      {!change && row.raw.note && <p className="text-[13px] text-ink-3">Note: {row.raw.note}</p>}
      {!row.excluded && row.need?.kind === 'differs' && (
        <VariantList
          row={row}
          variants={row.need.variants}
          onAnswer={(variant, answer) => onFix({ variants: { [variant.id]: answer } })}
          onSpot={onSpot}
        />
      )}
      {!row.excluded && row.need?.kind === 'agents' && (
        <AgentsForm
          row={row}
          candidates={row.need.candidates}
          onSave={(candidateId) => onFix({ targets: { [looseKey(row.need?.kind === 'agents' ? row.need.entry : '')]: candidateId } })}
        />
      )}
      {!row.excluded && row.need?.kind === 'wording' && (
        <WordingForm row={row} needsText={row.need.text} needsWhen={row.need.when} onSave={onFix} />
      )}
      {!row.excluded && row.need?.kind === 'conflict' && (
        <div className="pt-0.5">
          <Button
            size="sm"
            onClick={() => onUseRow(row.need?.kind === 'conflict' ? row.need.otherLines : [])}
            aria-label={`Use row ${row.line} and exclude ${
              row.need.otherLines.length === 1 ? `row ${row.need.otherLines[0]}` : `rows ${row.need.otherLines.join(', ')}`
            }`}
          >
            Use this row
          </Button>
        </div>
      )}
    </>
  )
}

/** One line per wording the file didn't expect, with the choice to replace it or keep it. */
function VariantList({
  row,
  variants,
  onAnswer,
  onSpot,
}: {
  row: PlannedRow
  variants: Variant[]
  onAnswer: (variant: Variant, answer: 'replace' | 'keep') => void
  onSpot: (agentIds: string[] | null) => void
}) {
  return (
    <ul className="space-y-1.5 pt-0.5">
      {variants.map((variant) => {
        const agents = count(variant.agentIds.length, 'agent')
        return (
          <li
            key={variant.id}
            onMouseEnter={() => onSpot(variant.agentIds)}
            onMouseLeave={() => onSpot(null)}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-line bg-surface px-3 py-2"
          >
            <span className="min-w-0 flex-[1_1_14rem]">“{variant.wording.text}”</span>
            <span className="text-[13px] text-ink-3 tabular-nums">{agents}</span>
            <span role="group" aria-label={`${agents} with this wording`} className="inline-flex gap-1.5">
              {(['replace', 'keep'] as const).map((answer) => (
                <Button
                  key={answer}
                  size="sm"
                  aria-pressed={variant.answer === answer}
                  aria-label={`${answer === 'replace' ? 'Replace' : 'Keep'} this wording on ${agents}, row ${row.line}`}
                  onClick={() => onAnswer(variant, answer)}
                  className={cx(variant.answer === answer && 'border-ink bg-sunken')}
                >
                  {answer === 'replace' ? 'Replace' : 'Keep'}
                </Button>
              ))}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

const FIELD =
  'w-full min-w-0 rounded-md border border-field bg-surface px-3 text-base text-ink placeholder:text-ink-3 sm:text-sm'

function WordingForm({
  row,
  needsText,
  needsWhen,
  onSave,
}: {
  row: PlannedRow
  needsText: boolean
  needsWhen: boolean
  onSave: (fix: Fix) => void
}) {
  const id = useId()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const whenRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(row.raw.text)
  const [when, setWhen] = useState(row.raw.when)
  const [errors, setErrors] = useState<{ text?: string; when?: string }>({})

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const checkedText = needsText ? checkText(text) : null
    const checkedWhen = needsWhen ? checkWhen(when) : null
    const next = {
      text: checkedText && !checkedText.ok ? checkedText.message : undefined,
      when: checkedWhen && !checkedWhen.ok ? checkedWhen.message : undefined,
    }
    if (next.text || next.when) {
      setErrors(next)
      ;(next.text ? textRef : whenRef).current?.focus()
      return
    }
    onSave({ ...(needsText && { text }), ...(needsWhen && { when }) })
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-lg space-y-2 pt-0.5">
      {needsText && (
        <div>
          <label htmlFor={`${id}-text`} className="sr-only">
            Wording for {row.name}
          </label>
          <textarea
            id={`${id}-text`}
            ref={textRef}
            rows={2}
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setErrors((previous) => ({ ...previous, text: undefined }))
            }}
            onKeyDown={(event) => {
              // Enter saves, as in a one-line field. Shift and Enter starts a new line.
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
            aria-invalid={errors.text ? true : undefined}
            aria-describedby={cx(`${id}-text-hint`, errors.text && `${id}-text-error`)}
            className={cx(FIELD, 'block py-2', errors.text && 'border-problem')}
          />
          <p id={`${id}-text-hint`} className="mt-1 text-[13px] text-ink-3">
            {TEXT_HINT}
          </p>
          {errors.text && (
            <p id={`${id}-text-error`} role="alert" className="mt-1 text-[13px] text-problem">
              {errors.text}
            </p>
          )}
        </div>
      )}
      {needsWhen && (
        <div>
          <label htmlFor={`${id}-when`} className="sr-only">
            When {row.name} applies
          </label>
          <input
            id={`${id}-when`}
            ref={whenRef}
            value={when}
            onChange={(event) => {
              setWhen(event.target.value)
              setErrors((previous) => ({ ...previous, when: undefined }))
            }}
            aria-invalid={errors.when ? true : undefined}
            aria-describedby={cx(`${id}-when-hint`, errors.when && `${id}-when-error`)}
            autoComplete="off"
            className={cx(FIELD, 'h-10 sm:h-9', errors.when && 'border-problem')}
          />
          <p id={`${id}-when-hint`} className="mt-1 text-[13px] text-ink-3">
            {WHEN_HINT}
          </p>
          {errors.when && (
            <p id={`${id}-when-error`} role="alert" className="mt-1 text-[13px] text-problem">
              {errors.when}
            </p>
          )}
        </div>
      )}
      <Button type="submit" aria-label={`Use this for row ${row.line}`}>
        {needsText ? 'Use wording' : 'Use'}
      </Button>
    </form>
  )
}

function AgentsForm({ row, candidates, onSave }: { row: PlannedRow; candidates: Candidate[]; onSave: (candidateId: string) => void }) {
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
    <form onSubmit={submit} noValidate className="pt-0.5">
      <fieldset aria-describedby={error ? `${name}-error` : undefined}>
        <legend className="sr-only">Which agents is row {row.line} for?</legend>
        <div className="flex flex-wrap gap-2">
          {candidates.map((candidate) => (
            <label
              key={candidate.id}
              className="flex h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 has-checked:border-ink has-checked:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent sm:h-9"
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
                aria-label={candidate.label}
                className="size-4 accent-ink outline-none"
              />
              {candidate.label}
              <span className="text-[13px] text-ink-3">{candidate.detail}</span>
            </label>
          ))}
          <Button type="submit" aria-label={`Use this choice for row ${row.line}`}>
            Use
          </Button>
        </div>
      </fieldset>
      {error && (
        <p id={`${name}-error`} role="alert" className="mt-1 text-[13px] text-problem">
          Pick one first.
        </p>
      )}
    </form>
  )
}
