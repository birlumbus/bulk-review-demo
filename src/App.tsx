import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { applyBatch, editByHand } from './domain/apply'
import type { ChangeFile } from './domain/csv'
import { count } from './domain/format'
import { planRows, summarize, type Fix, type Fixes, type PlannedRow } from './domain/plan'
import { createSeed, type DemoData } from './domain/seed'
import { displayValue, settingDef } from './domain/settings'
import type { SettingKey } from './domain/types'
import { planUndo, undoBatch, undoStatus } from './domain/undo'
import { ConfirmStep } from './steps/ConfirmStep'
import { PreviewStep } from './steps/PreviewStep'
import { ResultStep } from './steps/ResultStep'
import { StartStep } from './steps/StartStep'
import { Button, Icon, cx } from './ui/primitives'
import { RecentChanges } from './views/RecentChanges'
import { ShopSettings, type EditTarget } from './views/ShopSettings'

type View = 'review' | 'recent' | 'shops'
type Step = 'start' | 'preview' | 'confirm' | 'result'

const VIEWS: { id: View; label: string; href: string }[] = [
  { id: 'review', label: 'Review a batch', href: '#/' },
  { id: 'recent', label: 'Recent changes', href: '#/recent' },
  { id: 'shops', label: 'Shop settings', href: '#/shops' },
]

const STEPS: { id: Step; label: string; heading: string }[] = [
  { id: 'start', label: 'Choose a file', heading: 'Choose a file of proposed changes' },
  { id: 'preview', label: 'Preview', heading: 'Preview what the file would do' },
  { id: 'confirm', label: 'Confirm', heading: 'Confirm the changes' },
  { id: 'result', label: 'Result', heading: 'Batch applied' },
]

/** Where the person is in reviewing one file. Kept here so it survives a visit to another screen. */
interface Flow {
  step: Step
  file: ChangeFile | null
  preparedBy: string | null
  fixes: Fixes
  excluded: number[]
  resultBatchId: string | null
}

const EMPTY_FLOW: Flow = { step: 'start', file: null, preparedBy: null, fixes: {}, excluded: [], resultBatchId: null }

type DataAction =
  | { type: 'apply'; id: string; at: number; fileName: string; plan: PlannedRow[] }
  | { type: 'undo'; batchId: string; at: number }
  | { type: 'edit'; shopId: string; setting: SettingKey; value: string | null; at: number }
  | { type: 'reset'; at: number }

function reducer(data: DemoData, action: DataAction): DemoData {
  switch (action.type) {
    case 'apply': {
      const result = applyBatch(data.shops, action.plan, action)
      return { shops: result.shops, batches: [result.batch, ...data.batches] }
    }
    case 'undo': {
      const batch = data.batches.find((candidate) => candidate.id === action.batchId)
      if (!batch || undoStatus(batch, action.at).state !== 'available') return data
      const result = undoBatch(data.shops, batch, action.at)
      return {
        shops: result.shops,
        batches: data.batches.map((candidate) => (candidate.id === batch.id ? result.batch : candidate)),
      }
    }
    case 'edit':
      return { ...data, shops: editByHand(data.shops, action.shopId, action.setting, action.value, action.at) }
    case 'reset':
      return createSeed(action.at)
  }
}

function readView(): View {
  const hash = window.location.hash.replace(/^#\/?/, '')
  return hash === 'recent' || hash === 'shops' ? hash : 'review'
}

/** The current screen, kept in the URL hash so the back button and links work on a static host. */
function useView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(readView)
  useEffect(() => {
    const onChange = () => setView(readView())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const go = useCallback((next: View) => {
    window.location.hash = next === 'review' ? '/' : `/${next}`
    setView(next)
  }, [])
  return [view, go]
}

function describeRow(row: PlannedRow): string {
  if (row.excluded) return `Row ${row.line} is excluded.`
  switch (row.outcome) {
    case 'will-apply':
      return `Row ${row.line} will now apply.`
    case 'no-change':
      return `Row ${row.line} now matches what is saved, so nothing will change.`
    case 'needs-input':
      return `Row ${row.line} still needs input. ${row.message}`
    case 'problem':
      return `Row ${row.line} can’t be used. ${row.message}`
  }
}

export default function App() {
  const [data, dispatch] = useReducer(reducer, undefined, () => createSeed(Date.now()))
  const [now, setNow] = useState(() => Date.now())
  const [view, go] = useView()
  const [flow, setFlow] = useState<Flow>(EMPTY_FLOW)
  const [shopTarget, setShopTarget] = useState<EditTarget | null>(null)
  const [status, setStatus] = useState({ text: '', id: 0 })

  const announce = useCallback((text: string) => setStatus((previous) => ({ text, id: previous.id + 1 })), [])

  const plan = useMemo(
    () =>
      flow.file
        ? planRows(flow.file.rows, data.shops, { fixes: flow.fixes, excluded: new Set(flow.excluded) })
        : [],
    [flow.file, flow.fixes, flow.excluded, data.shops],
  )
  const summary = useMemo(() => summarize(plan), [plan])

  const step = STEPS.find((candidate) => candidate.id === flow.step) ?? STEPS[0]!
  const heading =
    view === 'review' ? step.heading : (VIEWS.find((candidate) => candidate.id === view)?.label ?? '')

  // When the screen changes, move focus to its heading so keyboard and
  // screen-reader users start at the top of the new content.
  const screen = `${view}/${flow.step}`
  const lastScreen = useRef(screen)
  const editorTakesFocus = view === 'shops' && shopTarget !== null
  useEffect(() => {
    document.title = `${heading} · Bulk change review demo`
    if (lastScreen.current === screen) return
    lastScreen.current = screen
    if (editorTakesFocus) return
    window.scrollTo({ top: 0 })
    document.getElementById('page-heading')?.focus({ preventScroll: true })
  }, [screen, heading, editorTakesFocus])

  useEffect(() => {
    if (view !== 'shops') setShopTarget(null)
  }, [view])

  /* Review flow */

  const replanned = (fixes: Fixes, excluded: number[], line: number) =>
    flow.file
      ? planRows(flow.file.rows, data.shops, { fixes, excluded: new Set(excluded) }).find((row) => row.line === line)
      : undefined

  const fixRow = (line: number, fix: Fix) => {
    const fixes = { ...flow.fixes, [line]: { ...flow.fixes[line], ...fix } }
    setFlow({ ...flow, fixes })
    const row = replanned(fixes, flow.excluded, line)
    if (row) announce(describeRow(row))
  }

  const resetFix = (line: number) => {
    const fixes = Object.fromEntries(Object.entries(flow.fixes).filter(([key]) => Number(key) !== line))
    setFlow({ ...flow, fixes })
    announce(`Your answer for row ${line} was cleared.`)
  }

  const excludeRows = (lines: number[]) => {
    setFlow({ ...flow, excluded: [...new Set([...flow.excluded, ...lines])] })
    announce(lines.length === 1 ? `Row ${lines[0]} excluded.` : `Rows ${lines.join(', ')} excluded.`)
  }

  const keepRow = (line: number, otherLines: number[]) => {
    setFlow({ ...flow, excluded: [...new Set([...flow.excluded, ...otherLines])] })
    const others = otherLines.length === 1 ? `Row ${otherLines[0]} is` : `Rows ${otherLines.join(', ')} are`
    announce(`Row ${line} will be used. ${others} excluded.`)
  }

  const includeRow = (line: number) => {
    const excluded = flow.excluded.filter((candidate) => candidate !== line)
    setFlow({ ...flow, excluded })
    const row = replanned(flow.fixes, excluded, line)
    announce(`Row ${line} included again.${row?.outcome === 'needs-input' ? ` ${row.message}` : ''}`)
  }

  const applyNow = () => {
    if (!flow.file || summary.changes.length === 0) {
      setFlow({ ...flow, step: 'preview' })
      return
    }
    const at = Date.now()
    const id = `batch-${at.toString(36)}`
    dispatch({ type: 'apply', id, at, fileName: flow.file.name, plan })
    setNow(at)
    setFlow({ ...flow, step: 'result', resultBatchId: id })
    announce(`${count(summary.changes.length, 'change')} applied from ${flow.file.name}.`)
  }

  /* Recent changes and shop settings */

  const undo = (batchId: string) => {
    const batch = data.batches.find((candidate) => candidate.id === batchId)
    if (!batch) return
    const at = Date.now()
    const preview = planUndo(batch, data.shops)
    dispatch({ type: 'undo', batchId, at })
    setNow(at)
    const skipped = preview.skip.length
    announce(
      `${batch.fileName} undone. ${count(preview.restore.length, 'value')} put back` +
        (skipped > 0 ? `, ${skipped} skipped because of later edits.` : '.'),
    )
  }

  const saveValue = (shopId: string, setting: SettingKey, value: string | null) => {
    const at = Date.now()
    dispatch({ type: 'edit', shopId, setting, value, at })
    setNow(at)
    const shop = data.shops.find((candidate) => candidate.id === shopId)
    const label = settingDef(setting).label
    announce(
      value === null
        ? `${label} for ${shop?.name} removed.`
        : `${label} for ${shop?.name} saved as ${displayValue(setting, value)}.`,
    )
  }

  const reset = () => {
    const at = Date.now()
    dispatch({ type: 'reset', at })
    setNow(at)
    setFlow(EMPTY_FLOW)
    setShopTarget(null)
    go('review')
    announce('The demo data is back to how it started.')
  }

  const resultBatch = data.batches.find((batch) => batch.id === flow.resultBatchId)
  const showCaption = view === 'review' && flow.step === 'start'

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2 focus-visible:z-20 focus-visible:rounded-lg focus-visible:bg-ink focus-visible:px-3 focus-visible:py-2 focus-visible:text-page"
      >
        Skip to content
      </a>

      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <Wordmark />
            <h1 className="text-[15px] leading-tight font-semibold">
              Fettle &amp; Spoke <span className="font-normal text-ink-3">shop admin</span>
            </h1>
            <span className="rounded-md border border-line-strong px-1.5 text-[12px] leading-5 font-medium text-ink-2">
              Demo
            </span>
          </div>
          <nav aria-label="Screens">
            <ul className="flex gap-1 rounded-[10px] bg-sunken p-1 text-sm">
              {VIEWS.map((item) => (
                <li key={item.id} className="flex-1">
                  <a
                    href={item.href}
                    aria-current={view === item.id ? 'page' : undefined}
                    className={cx(
                      'flex h-8 items-center justify-center rounded-md px-3 whitespace-nowrap max-sm:px-1.5 max-sm:text-[13px]',
                      view === item.id
                        ? 'bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--color-line)]'
                        : 'text-ink-2 hover:text-ink',
                    )}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 sm:px-6 sm:pt-7">
        {showCaption && (
          <p className="mb-6 max-w-3xl border-l-2 border-line-strong pl-3.5 text-sm text-ink-2">
            <span className="font-medium text-ink">About this demo.</span> It shows a person checking a batch of
            changes that an AI agent or a script prepared as a CSV file, before anything is saved. Each row is filed
            under Problems, Needs input, Will apply or No change, and the confirmation table shows every old value
            struck through beside its replacement, with risky changes flagged. An applied batch can be undone for 30
            days, and undo skips any value that was edited afterwards and says which rows it skipped and why.
          </p>
        )}

        {view === 'review' && <StepList current={flow.step} />}

        <h2 id="page-heading" tabIndex={-1} className="text-xl font-semibold tracking-tight sm:text-[22px]">
          {heading}
        </h2>

        <div className="mt-3 pb-10">
          {view === 'review' && flow.step === 'start' && (
            <StartStep
              onChoose={(file, preparedBy) =>
                setFlow({ ...EMPTY_FLOW, step: 'preview', file, preparedBy })
              }
            />
          )}
          {view === 'review' && flow.step === 'preview' && flow.file && (
            <PreviewStep
              file={flow.file}
              preparedBy={flow.preparedBy}
              plan={plan}
              summary={summary}
              onFix={fixRow}
              onResetFix={resetFix}
              onExclude={excludeRows}
              onUseRow={keepRow}
              onInclude={includeRow}
              onBack={() => setFlow(EMPTY_FLOW)}
              onContinue={() => setFlow({ ...flow, step: 'confirm' })}
            />
          )}
          {view === 'review' && flow.step === 'confirm' && flow.file && (
            <ConfirmStep
              file={flow.file}
              plan={plan}
              summary={summary}
              onBack={() => setFlow({ ...flow, step: 'preview' })}
              onApply={applyNow}
            />
          )}
          {view === 'review' && flow.step === 'result' && resultBatch && (
            <ResultStep
              batch={resultBatch}
              onRecent={() => go('recent')}
              onShops={() => go('shops')}
              onAnother={() => setFlow(EMPTY_FLOW)}
            />
          )}
          {view === 'recent' && (
            <RecentChanges
              shops={data.shops}
              batches={data.batches}
              now={now}
              onUndo={undo}
              onEditValue={(shopId, setting) => {
                setShopTarget({ shopId, setting })
                go('shops')
              }}
            />
          )}
          {view === 'shops' && (
            <ShopSettings shops={data.shops} batches={data.batches} target={shopTarget} onSave={saveValue} />
          )}
        </div>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-4 text-sm text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            Fettle &amp; Spoke, its shops and all the data here are made up. Nothing is saved or sent anywhere, and
            reloading the page starts again.
          </p>
          <Button size="sm" onClick={reset} className="self-start sm:self-auto">
            <Icon name="undo" />
            Reset demo data
          </Button>
        </div>
      </footer>

      <div role="status" aria-live="polite" className="sr-only">
        <span key={status.id}>{status.text}</span>
      </div>
    </div>
  )
}

function StepList({ current }: { current: Step }) {
  const currentIndex = STEPS.findIndex((step) => step.id === current)
  return (
    <nav aria-label="Steps" className="mb-3">
      <ol className="flex items-center gap-2 text-sm">
        {STEPS.map((step, index) => {
          const done = index < currentIndex
          const isCurrent = index === currentIndex
          return (
            <li key={step.id} aria-current={isCurrent ? 'step' : undefined} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cx(
                  'inline-grid size-5.5 place-items-center rounded-full text-[12px] font-semibold tabular-nums',
                  isCurrent && 'bg-ink text-page',
                  done && 'bg-apply-soft text-apply',
                  !isCurrent && !done && 'border border-line-strong text-ink-3',
                )}
              >
                {done ? <Icon name="check" className="size-3.5" /> : index + 1}
              </span>
              <span className={cx(isCurrent ? 'font-medium text-ink' : 'text-ink-3 max-sm:sr-only')}>
                <span className="sr-only">
                  Step {index + 1} of {STEPS.length}
                  {done ? ', done' : ''}:{' '}
                </span>
                {step.label}
              </span>
              {index < STEPS.length - 1 && <span aria-hidden="true" className="h-px w-4 bg-line-strong sm:w-8" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Wordmark() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" focusable="false" className="shrink-0">
      <rect width="28" height="28" rx="7" className="fill-ink" />
      <g className="stroke-page" fill="none" strokeLinecap="round">
        <circle cx="14" cy="14" r="7.25" strokeWidth="1.75" />
        <path d="M14 6.75v14.5M6.75 14h14.5M8.9 8.9l10.2 10.2M19.1 8.9L8.9 19.1" strokeWidth="1" />
      </g>
      <circle cx="14" cy="14" r="1.6" className="fill-page" />
    </svg>
  )
}
