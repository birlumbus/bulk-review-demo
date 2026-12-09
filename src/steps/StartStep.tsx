import { useId, useState, type DragEvent } from 'react'
import { readChangeFile, type ChangeFile } from '../domain/csv'
import { count } from '../domain/format'
import { SAMPLES } from '../domain/samples'
import { SETTINGS } from '../domain/settings'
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
  onChoose: (file: ChangeFile, preparedBy: string | null) => void
}

export function StartStep({ onChoose }: StartStepProps) {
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
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-labelledby="samples-heading">
        <h3 id="samples-heading" className="mb-2 text-sm font-medium text-ink-2">
          Sample files
        </h3>
        <Panel>
          <ul className="divide-y divide-line">
            {samples.map((sample) => (
              <li key={sample.name} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-mono text-sm font-medium">
                    <Icon name="file" className="text-ink-3" />
                    {sample.name}
                  </p>
                  <p className="mt-1 text-[13px] text-ink-3">
                    {sample.preparedBy} · {count(sample.rowCount, 'row')}
                  </p>
                  <p className="mt-1 text-ink-2">{sample.summary}</p>
                </div>
                <div className="flex items-center gap-1 sm:flex-col sm:items-stretch">
                  <Button
                    variant="primary"
                    onClick={() => open(sample.name, sample.text, sample.preparedBy)}
                    aria-label={`Review ${sample.name}`}
                  >
                    Review this file
                  </Button>
                  <a
                    href={sample.href}
                    download={sample.name}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm text-ink-2 hover:bg-sunken hover:text-ink sm:h-8"
                    aria-label={`Download ${sample.name}`}
                  >
                    <Icon name="download" />
                    Download
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </section>

      <section aria-labelledby="upload-heading">
        <h3 id="upload-heading" className="mb-2 text-sm font-medium text-ink-2">
          Your own file
        </h3>
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cx(
            'rounded-xl border border-dashed p-4 text-center transition-colors',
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
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-4 font-medium hover:bg-sunken peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
          >
            <Icon name="upload" />
            Choose a CSV file
          </label>
          <p className="mt-2 text-[13px] text-ink-3">
            Or drop one here. The file is read in this browser tab and is not sent anywhere.
          </p>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-problem-soft px-3 py-2 text-sm text-problem">
            {error}
          </p>
        )}

        <details className="group mt-3 rounded-xl border border-line bg-surface">
          <summary className="flex list-none items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
            What the file needs
            <Icon name="chevron" className="text-ink-3 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-2 border-t border-line px-4 py-3 text-sm text-ink-2">
            <p>
              One change per row. The first row names the columns: <Code>shop</Code>, <Code>setting</Code> and{' '}
              <Code>value</Code>, and if wanted <Code>action</Code> (<Code>set</Code> or <Code>delete</Code>) and{' '}
              <Code>note</Code>.
            </p>
            <p>Settings that can be changed:</p>
            <ul className="space-y-1">
              {SETTINGS.map((def) => (
                <li key={def.key}>
                  <Code>{def.key}</Code> <span className="text-ink-3">· {def.hint}</span>
                </li>
              ))}
            </ul>
          </div>
        </details>
      </section>
    </div>
  )
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-sunken px-1 py-0.5 font-mono text-[13px] text-ink">{children}</code>
}
