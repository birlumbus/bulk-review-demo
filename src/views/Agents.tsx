import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Batch } from '../domain/apply'
import { formatDate } from '../domain/format'
import { TEXT_HINT, WHEN_HINT, checkText, checkWhen } from '../domain/instructions'
import { EVERY_REPLY, TOO_MANY, loadOf, totalOf, type Agent, type Revision, type Wording } from '../domain/types'
import { FleetGrid } from '../ui/FleetGrid'
import { PICKED_RING } from '../ui/grid'
import { Button, Panel, cx } from '../ui/primitives'

interface AgentsProps {
  agents: Agent[]
  batches: Batch[]
  onSave: (agentId: string, key: string, name: string, value: Wording | null) => void
}

export function Agents({ agents, batches, onSave }: AgentsProps) {
  const selectId = useId()
  const [pickedId, setPickedId] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const refocus = useRef<string | null>(null)

  const picked = agents.find((agent) => agent.id === pickedId)
  const regions = useMemo(() => {
    const byRegion = new Map<string, Agent[]>()
    for (const agent of agents) {
      const members = byRegion.get(agent.region)
      if (members) members.push(agent)
      else byRegion.set(agent.region, [agent])
    }
    return [...byRegion]
  }, [agents])

  const pick = (id: string) => {
    setPickedId(id)
    setEditing(null)
  }

  // After an edit is saved or cancelled, focus goes back to the row's Edit button,
  // or to the agent's name if the instruction is gone.
  useEffect(() => {
    const key = refocus.current
    if (key === null || editing !== null) return
    refocus.current = null
    ;(document.getElementById(`edit-${key}`) ?? headingRef.current)?.focus()
  })

  const instructions = useMemo(() => {
    if (!picked) return []
    return Object.entries(picked.instructions)
      .filter((entry): entry is [string, Revision & { value: Wording }] => entry[1].value !== null)
      .sort(([, a], [, b]) => {
        const standing = Number(b.value.when === EVERY_REPLY) - Number(a.value.when === EVERY_REPLY)
        return standing || a.name.localeCompare(b.name)
      })
  }, [picked])

  const sourceText = (revision: Revision): string => {
    if (revision.source.kind === 'seed') return ''
    if (revision.source.kind === 'hand') return `By hand, ${formatDate(revision.at)}`
    const batchId = revision.source.batchId
    return `${batches.find((batch) => batch.id === batchId)?.fileName ?? 'A batch'}, ${formatDate(revision.at)}`
  }

  const close = (key: string) => {
    refocus.current = key
    setEditing(null)
  }

  const load = picked ? loadOf(picked) : 0

  return (
    <div>
      <FleetGrid
        agents={agents}
        className="mt-4"
        onPick={(agent) => pick(agent.id)}
        mark={(agent) => agent.id === pickedId && PICKED_RING}
      />

      <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor={selectId} className="font-medium">
          Agent
        </label>
        <select
          id={selectId}
          value={pickedId}
          onChange={(event) => pick(event.target.value)}
          className="h-10 min-w-56 rounded-md border border-field bg-surface px-2.5 text-base text-ink sm:h-9 sm:text-sm"
        >
          <option value="">Choose an agent</option>
          {regions.map(([region, members]) => (
            <optgroup key={region} label={region}>
              {members.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {!picked && <span className="text-[13px] text-ink-3">or pick one on the grid</span>}
      </div>

      {picked && (
        <section aria-labelledby="agent-name" className="mt-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 id="agent-name" ref={headingRef} tabIndex={-1} className="font-semibold">
              {picked.name}
            </h3>
            <p className="text-[13px] text-ink-3">
              {picked.region} ·{' '}
              <span className={cx(load >= TOO_MANY && 'font-medium text-ask')}>
                {load} on every reply{load >= TOO_MANY ? ', too many' : ''}
              </span>{' '}
              · {totalOf(picked)} in all
            </p>
          </div>

          <Panel className="mt-2 overflow-hidden">
            <table role="table" className="stack-table w-full border-collapse text-left sm:table-fixed">
              <caption className="sr-only">Instructions for {picked.name}. Those that apply on every reply are listed first.</caption>
              <thead role="rowgroup">
                <tr role="row" className="border-b border-line text-[13px] text-ink-3">
                  <th role="columnheader" scope="col" className="py-2 pl-4 font-medium sm:w-[11rem]">
                    Instruction
                  </th>
                  <th role="columnheader" scope="col" className="py-2 pl-4 font-medium">
                    Wording
                  </th>
                  <th role="columnheader" scope="col" className="py-2 pl-4 font-medium sm:w-[13rem]">
                    Last changed
                  </th>
                  <th role="columnheader" scope="col" className="py-2 pr-4 pl-4 sm:w-[4.5rem]">
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-line">
                {instructions.map(([key, revision]) => (
                  <tr key={key} role="row" className="align-baseline max-sm:px-4 max-sm:py-3">
                    <th role="rowheader" scope="row" className="font-medium sm:py-2.5 sm:pl-4">
                      {revision.name}
                    </th>
                    {editing === key ? (
                      <td role="cell" colSpan={3} className="max-sm:mt-2 sm:py-2.5 sm:pr-4 sm:pl-4">
                        <EditForm
                          agent={picked}
                          revision={revision}
                          onSave={(value) => {
                            onSave(picked.id, key, revision.name, value)
                            close(key)
                          }}
                          onCancel={() => close(key)}
                        />
                      </td>
                    ) : (
                      <>
                        <td role="cell" className="max-sm:mt-1 sm:py-2.5 sm:pl-4">
                          {revision.value.text}
                          <span
                            className={cx(
                              'mt-0.5 block text-[13px]',
                              revision.value.when === EVERY_REPLY ? 'font-medium text-ink-2' : 'text-ink-3',
                            )}
                          >
                            {revision.value.when}
                          </span>
                        </td>
                        <td role="cell" className="text-[13px] text-ink-3 max-sm:mt-1 sm:py-2.5 sm:pl-4">
                          {sourceText(revision)}
                        </td>
                        <td role="cell" className="max-sm:mt-2 sm:py-1.5 sm:pr-4 sm:pl-4 sm:text-right">
                          <Button
                            id={`edit-${key}`}
                            size="sm"
                            variant="quiet"
                            onClick={() => setEditing(key)}
                            aria-label={`Edit ${revision.name}`}
                            className="max-sm:-ml-2.5"
                          >
                            Edit
                          </Button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </section>
      )}
    </div>
  )
}

const FIELD = 'w-full min-w-0 rounded-md border border-field bg-surface px-3 text-base text-ink sm:text-sm'

function EditForm({
  agent,
  revision,
  onSave,
  onCancel,
}: {
  agent: Agent
  revision: Revision & { value: Wording }
  onSave: (value: Wording | null) => void
  onCancel: () => void
}) {
  const id = useId()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const whenRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(revision.value.text)
  const [when, setWhen] = useState(revision.value.when)
  const [errors, setErrors] = useState<{ text?: string; when?: string }>({})

  useEffect(() => {
    textRef.current?.focus()
  }, [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const checkedText = checkText(text)
    const checkedWhen = checkWhen(when)
    if (!checkedText.ok || !checkedWhen.ok) {
      setErrors({ text: checkedText.ok ? undefined : checkedText.message, when: checkedWhen.ok ? undefined : checkedWhen.message })
      ;(checkedText.ok ? whenRef : textRef).current?.focus()
      return
    }
    onSave({ text: checkedText.value, when: checkedWhen.value })
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-2">
      <div>
        <label htmlFor={`${id}-text`} className="sr-only">
          Wording for {revision.name}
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
            if (event.key === 'Escape') onCancel()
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
      <div>
        <label htmlFor={`${id}-when`} className="sr-only">
          When {revision.name} applies
        </label>
        <input
          id={`${id}-when`}
          ref={whenRef}
          value={when}
          onChange={(event) => {
            setWhen(event.target.value)
            setErrors((previous) => ({ ...previous, when: undefined }))
          }}
          onKeyDown={(event) => event.key === 'Escape' && onCancel()}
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" aria-label={`Save ${revision.name} for ${agent.name}`}>
          Save
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="quiet" onClick={() => onSave(null)} aria-label={`Remove ${revision.name} from ${agent.name}`} className="sm:ml-auto">
          Remove
        </Button>
      </div>
    </form>
  )
}
