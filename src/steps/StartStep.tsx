import { useId, useState, type DragEvent } from 'react'
import { readChangeFile, type ChangeFile } from '../domain/csv'
import { count } from '../domain/format'
import { SAMPLES } from '../domain/samples'
import { Button, Icon, Panel, cx } from '../ui/primitives'

const MAX_BYTES = 1_000_000

const samples = SAMPLES.map((sample) => {
  const read = readChangeFile(sample.name, sample.text)
  return {
    ...sample,
    rowCount: read.ok ? read.file.rows.length : 0,
    href: `data:text/csv;charset=utf-8,${encodeURIComponent(sample.text)}`,
  }
})

interface StartStepProps {
  /** True on a first visit: the first file's row glows. */
  cue: boolean
  onChoose: (file: ChangeFile, preparedBy: string | null) => void
}

export function StartStep({ cue, onChoose }: StartStepProps) {
  const inputId = useId()
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const open = (name: string, text: string, preparedBy: string | null) => {
    const result = readChangeFile(name, text)
    if (!result.ok) {
      setError(`${name} could not be read. ${result.error}`)
      return
    }
    setError(null)
    onChoose(result.file, preparedBy)
  }

  const openUpload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BYTES) {
      setError(`${file.name} is too large for this demo, which reads files up to 1 MB.`)
      return
    }
    open(file.name, await file.text(), null)
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void openUpload(event.dataTransfer.files[0])
  }

  return (
    <div>
      {/* The rows round their own corners, so the glow on the first row is not cut off by the panel. */}
      <Panel className="mt-4">
        <ul aria-label="Sample files" className="divide-y divide-line">
          {samples.map((sample, index) => (
            <li
              key={sample.name}
              data-cue={cue && index === 0 ? 'file' : undefined}
              className="relative flex items-center gap-3 px-4 py-3 first:rounded-t-[7px] last:rounded-b-[7px] hover:bg-sunken/60"
            >
              <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
                <span className="block font-mono text-[13px] font-medium sm:w-56">{sample.name}</span>
                <span className="block text-[13px] text-ink-3">
                  {sample.preparedBy} · {count(sample.rowCount, 'row')}
                </span>
              </div>
              {/* The button's hit area is the whole row, so the whole row is what glows. The first file is the one to start with. */}
              <Button
                size="sm"
                variant={index === 0 ? 'primary' : 'secondary'}
                onClick={() => open(sample.name, sample.text, sample.preparedBy)}
                aria-label={`Review ${sample.name}`}
                className="after:absolute after:inset-0"
              >
                Review
                <Icon name="arrowRight" className="size-3.5" />
              </Button>
              <a
                href={sample.href}
                download={sample.name}
                aria-label={`Download ${sample.name}`}
                title="Download"
                className="relative z-10 inline-grid size-9 place-items-center rounded-md text-ink-3 hover:bg-line hover:text-ink sm:size-7"
              >
                <Icon name="download" />
              </a>
            </li>
          ))}
        </ul>
      </Panel>

      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cx(
          'mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-4 py-3 transition-colors',
          dragging ? 'border-accent bg-surface' : 'border-field/70',
        )}
      >
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          className="peer sr-only"
          onChange={(event) => {
            void openUpload(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <label
          htmlFor={inputId}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 font-medium hover:bg-sunken peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent sm:h-9"
        >
          <Icon name="upload" />
          Choose a CSV file
        </label>
        <span className="text-[13px] text-ink-3">or drop one here</span>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-problem-soft px-3 py-2 text-problem">
          {error}
        </p>
      )}

      <details className="group mt-3">
        <summary className="inline-flex list-none items-center gap-1 rounded text-[13px] text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          File format
          <Icon name="chevron" className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2 space-y-2 text-[13px] text-ink-2">
          <p>
            One change per row. Each row needs <Code>action</Code> (<Code>add</Code>, <Code>update</Code> or{' '}
            <Code>remove</Code>), <Code>instruction</Code> (its name) and <Code>agents</Code>.
          </p>
          <ul className="space-y-1">
            <li>
              <Code>agents</Code> <span className="text-ink-3">all, or regions and agents by name, separated by semicolons</span>
            </li>
            <li>
              <Code>text</Code> <span className="text-ink-3">the wording to save</span>
            </li>
            <li>
              <Code>when</Code> <span className="text-ink-3">Every reply, or a condition such as: When a price is asked for</span>
            </li>
            <li>
              <Code>replaces</Code>{' '}
              <span className="text-ink-3">for an update, the wording the file expects to find. Agents with other wording become a question.</span>
            </li>
            <li>
              <Code>note</Code> <span className="text-ink-3">shown beside the row</span>
            </li>
          </ul>
        </div>
      </details>
    </div>
  )
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-line px-1 py-0.5 font-mono text-ink">{children}</code>
}
