import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { applyBatch, editByHand } from './domain/apply'
import type { ChangeFile } from './domain/csv'
import { count } from './domain/format'
import { planRows, summarize, type Fix, type Fixes, type PlannedRow } from './domain/plan'
import { ORGANISATION, createSeed, type DemoData } from './domain/seed'
import type { Wording } from './domain/types'
import { planUndo, undoBatch, undoStatus } from './domain/undo'
import { ConfirmStep } from './steps/ConfirmStep'
import { PreviewStep } from './steps/PreviewStep'
import { ResultStep } from './steps/ResultStep'
import { StartStep } from './steps/StartStep'
import { CueLayer } from './ui/CueLayer'
import { Button, cx } from './ui/primitives'
import { Agents } from './views/Agents'
import { History } from './views/History'

type View = 'review' | 'history' | 'agents'
type Step = 'start' | 'preview' | 'confirm' | 'result'
/**
 * The path a first visit is led along: pick the first file, point at a row of
 * each kind of change, continue, apply. The next thing to do has a glowing outline, which glides
 * from each one to the next (CueLayer), and nothing is written to explain it.
 * It only moves forward, and ends once a batch is applied.
 */
type Cue = 'file' | 'row' | 'continue' | 'apply' | 'done'

const VIEWS: { id: View; label: string; href: string }[] = [
  { id: 'review', label: 'Review', href: '#/' },
  { id: 'history', label: 'History', href: '#/history' },
  { id: 'agents', label: 'Agents', href: '#/agents' },
]

const STEPS: { id: Step; heading: string }[] = [
  { id: 'start', heading: 'Choose a file' },
  { id: 'preview', heading: 'Preview' },
  { id: 'confirm', heading: 'Confirm' },
  { id: 'result', heading: 'Batch applied' },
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
  | { type: 'edit'; agentId: string; key: string; name: string; value: Wording | null; at: number }
  | { type: 'reset'; at: number }

function reducer(data: DemoData, action: DataAction): DemoData {
  switch (action.type) {
    case 'apply': {
      const result = applyBatch(data.agents, action.plan, action)
      return { agents: result.agents, batches: [result.batch, ...data.batches] }
    }
    case 'undo': {
      const batch = data.batches.find((candidate) => candidate.id === action.batchId)
      if (!batch || undoStatus(batch, action.at).state !== 'available') return data
      const result = undoBatch(data.agents, batch, action.at)
      return {
        agents: result.agents,
        batches: data.batches.map((candidate) => (candidate.id === batch.id ? result.batch : candidate)),
      }
    }
    case 'edit':
      return { ...data, agents: editByHand(data.agents, action.agentId, action.key, action.name, action.value, action.at) }
    case 'reset':
      return createSeed(action.at)
  }
}

function readView(): View {
  const hash = window.location.hash.replace(/^#\/?/, '')
  return hash === 'history' || hash === 'agents' ? hash : 'review'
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
      return `Row ${row.line} will now apply to ${count(row.counts.change, 'agent')}.`
    case 'no-change':
      return `Row ${row.line} now changes nothing.`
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
  const [status, setStatus] = useState({ text: '', id: 0 })
  const [cue, setCue] = useState<Cue>('file')

  const announce = useCallback((text: string) => setStatus((previous) => ({ text, id: previous.id + 1 })), [])
  const cueFollowed = useCallback(() => setCue((at) => (at === 'row' ? 'continue' : at)), [])

  const plan = useMemo(
    () =>
      flow.file
        ? planRows(flow.file.rows, data.agents, { fixes: flow.fixes, excluded: new Set(flow.excluded) })
        : [],
    [flow.file, flow.fixes, flow.excluded, data.agents],
  )
  const summary = useMemo(() => summarize(plan), [plan])

  const step = STEPS.find((candidate) => candidate.id === flow.step) ?? STEPS[0]!
  const heading =
    view === 'review' ? step.heading : (VIEWS.find((candidate) => candidate.id === view)?.label ?? '')

  // When the screen changes, move focus to its heading so keyboard and
  // screen-reader users start at the top of the new content.
  const screen = `${view}/${flow.step}`
  const lastScreen = useRef(screen)
  useEffect(() => {
    document.title = `${heading} · Agent admin demo`
    if (lastScreen.current === screen) return
    lastScreen.current = screen
    window.scrollTo({ top: 0 })
    document.getElementById('page-heading')?.focus({ preventScroll: true })
  }, [screen, heading])

  /* Review flow */

  const replanned = (fixes: Fixes, excluded: number[], line: number) =>
    flow.file
      ? planRows(flow.file.rows, data.agents, { fixes, excluded: new Set(excluded) }).find((row) => row.line === line)
      : undefined

  // An answer is added to the row's earlier answers: a row can have several questions.
  const fixRow = (line: number, fix: Fix) => {
    const earlier = flow.fixes[line]
    const merged: Fix = {
      ...earlier,
      ...fix,
      targets: { ...earlier?.targets, ...fix.targets },
      variants: { ...earlier?.variants, ...fix.variants },
    }
    const fixes = { ...flow.fixes, [line]: merged }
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
    if (!flow.file || summary.rows.length === 0) {
      setFlow({ ...flow, step: 'preview' })
      return
    }
    const at = Date.now()
    const id = `batch-${at.toString(36)}`
    dispatch({ type: 'apply', id, at, fileName: flow.file.name, plan })
    setNow(at)
    setFlow({ ...flow, step: 'result', resultBatchId: id })
    announce(`${flow.file.name} applied to ${count(summary.agentsTouched, 'agent')}.`)
  }

  /* History and agents */

  const undo = (batchId: string) => {
    const batch = data.batches.find((candidate) => candidate.id === batchId)
    if (!batch) return
    const at = Date.now()
    const preview = planUndo(batch, data.agents)
    dispatch({ type: 'undo', batchId, at })
    setNow(at)
    const skipped = preview.skip.length
    announce(
      `${batch.fileName} undone. ${count(preview.restore.length, 'instruction')} put back` +
        (skipped > 0 ? `, ${skipped} skipped because of later changes.` : '.'),
    )
  }

  const saveInstruction = (agentId: string, key: string, name: string, value: Wording | null) => {
    const at = Date.now()
    dispatch({ type: 'edit', agentId, key, name, value, at })
    setNow(at)
    const agent = data.agents.find((candidate) => candidate.id === agentId)
    announce(value === null ? `${name} removed from ${agent?.name}.` : `${name} for ${agent?.name} saved.`)
  }

  const reset = () => {
    const at = Date.now()
    dispatch({ type: 'reset', at })
    setNow(at)
    setFlow(EMPTY_FLOW)
    go('review')
    announce('The demo data is back to how it started.')
  }

  const resultBatch = data.batches.find((batch) => batch.id === flow.resultBatchId)

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2 focus-visible:z-40 focus-visible:rounded-lg focus-visible:bg-ink focus-visible:px-3 focus-visible:py-2 focus-visible:text-page"
      >
        Skip to content
      </a>

      <header className="border-b border-line-strong bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-col px-4 sm:h-14 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5 max-sm:pt-3">
            <Wordmark />
            <h1 className="font-semibold">Agent admin</h1>
            <span className="text-ink-3">{ORGANISATION}</span>
          </div>
          <nav aria-label="Screens" className="sm:self-stretch">
            <ul className="-mb-px flex gap-5 sm:h-full sm:gap-6">
              {VIEWS.map((item) => (
                <li key={item.id}>
                  <a
                    href={item.href}
                    aria-current={view === item.id ? 'page' : undefined}
                    className={cx(
                      'flex h-10 items-center border-b-2 whitespace-nowrap sm:h-full',
                      view === item.id
                        ? 'border-ink font-medium text-ink'
                        : 'border-transparent text-ink-2 hover:text-ink',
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

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 sm:px-6 sm:pt-8">
        <h2 id="page-heading" tabIndex={-1} className="text-xl font-semibold tracking-tight">
          {heading}
        </h2>

        <div className="mt-1 pb-10">
          {view === 'review' && flow.step === 'start' && (
            <StartStep
              cue={cue === 'file'}
              onChoose={(file, preparedBy) => {
                setFlow({ ...EMPTY_FLOW, step: 'preview', file, preparedBy })
                setCue((at) => (at === 'file' ? 'row' : at))
              }}
            />
          )}
          {view === 'review' && flow.step === 'preview' && flow.file && (
            <PreviewStep
              agents={data.agents}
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
              onContinue={() => {
                setFlow({ ...flow, step: 'confirm' })
                setCue((at) => (at === 'row' || at === 'continue' ? 'apply' : at))
              }}
              cue={cue === 'row' || cue === 'continue' ? cue : null}
              onCueFollowed={cueFollowed}
            />
          )}
          {view === 'review' && flow.step === 'confirm' && flow.file && (
            <ConfirmStep
              agents={data.agents}
              file={flow.file}
              plan={plan}
              summary={summary}
              onBack={() => setFlow({ ...flow, step: 'preview' })}
              onApply={() => {
                applyNow()
                setCue('done')
              }}
              cue={cue === 'apply'}
            />
          )}
          {view === 'review' && flow.step === 'result' && resultBatch && (
            <ResultStep
              agents={data.agents}
              batch={resultBatch}
              onHistory={() => go('history')}
              onAnother={() => setFlow(EMPTY_FLOW)}
            />
          )}
          {view === 'history' && <History agents={data.agents} batches={data.batches} now={now} onUndo={undo} />}
          {view === 'agents' && <Agents agents={data.agents} batches={data.batches} onSave={saveInstruction} />}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl justify-end px-4 py-4 sm:px-6">
        <Button size="sm" variant="quiet" onClick={reset}>
          Reset demo data
        </Button>
      </footer>

      <div role="status" aria-live="polite" className="sr-only">
        <span key={status.id}>{status.text}</span>
      </div>

      <CueLayer />
    </div>
  )
}

/** Nine squares, one of them marked: the agent grid in small. */
function Wordmark() {
  return (
    <svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true" focusable="false" className="shrink-0">
      <rect width="28" height="28" rx="6" className="fill-ink" />
      {[0, 1, 2].flatMap((row) =>
        [0, 1, 2].map((column) => (
          <rect
            key={`${row}-${column}`}
            x={6.5 + column * 5.5}
            y={6.5 + row * 5.5}
            width="4"
            height="4"
            rx="1"
            className={row === 1 && column === 2 ? 'fill-flag' : 'fill-page'}
            opacity={row === 1 && column === 2 ? 1 : 0.55 + ((row * 3 + column) % 3) * 0.2}
          />
        )),
      )}
    </svg>
  )
}
