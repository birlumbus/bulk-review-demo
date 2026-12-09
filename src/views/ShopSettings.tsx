import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { Batch } from '../domain/apply'
import { formatDate } from '../domain/format'
import { SETTINGS, checkValue, displayValue, type SettingDef } from '../domain/settings'
import { revisionOf, type Revision, type SettingKey, type Shop } from '../domain/types'
import { Button, Icon, Panel, Tag, cx } from '../ui/primitives'

export interface EditTarget {
  shopId: string
  setting: SettingKey
}

interface ShopSettingsProps {
  shops: Shop[]
  batches: Batch[]
  /** A value to open for editing straight away, when arriving from a batch. */
  target: EditTarget | null
  onSave: (shopId: string, setting: SettingKey, value: string | null) => void
}

function lastChanged(revision: Revision | null, batches: readonly Batch[]): string {
  if (!revision) return 'Never set'
  switch (revision.source.kind) {
    case 'seed':
      return 'Starting value'
    case 'hand':
      return `By hand, ${formatDate(revision.at)}`
    case 'batch': {
      const { batchId } = revision.source
      const batch = batches.find((candidate) => candidate.id === batchId)
      return `${batch?.fileName ?? 'A batch'}, ${formatDate(revision.at)}`
    }
  }
}

export function ShopSettings({ shops, batches, target, onSave }: ShopSettingsProps) {
  const selectId = useId()
  const [shopId, setShopId] = useState(target?.shopId ?? shops[0]?.id ?? '')
  const [editing, setEditing] = useState<SettingKey | null>(target?.setting ?? null)
  const editButtons = useRef(new Map<SettingKey, HTMLButtonElement>())
  const returnFocusTo = useRef<SettingKey | null>(null)

  const shop = shops.find((candidate) => candidate.id === shopId) ?? shops[0]

  // After an edit is saved or cancelled, put focus back on the row's Edit button.
  useEffect(() => {
    if (editing === null && returnFocusTo.current) {
      editButtons.current.get(returnFocusTo.current)?.focus()
      returnFocusTo.current = null
    }
  }, [editing])

  if (!shop) return null

  const close = (setting: SettingKey) => {
    returnFocusTo.current = setting
    setEditing(null)
  }

  return (
    <div>
      <p className="max-w-prose text-ink-2">
        The values the batches change. Editing one here counts as a later edit, so an undo of an earlier batch will
        leave it alone.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor={selectId} className="text-sm font-medium">
          Shop
        </label>
        <select
          id={selectId}
          value={shop.id}
          onChange={(event) => {
            setShopId(event.target.value)
            setEditing(null)
          }}
          className="h-10 rounded-lg border border-field bg-surface px-3 text-base sm:text-[15px]"
        >
          {shops.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
              {candidate.active ? '' : ' (switched off)'}
            </option>
          ))}
        </select>
        {shop.active ? (
          <Tag tone="apply">Open to customers</Tag>
        ) : (
          <Tag tone="ask">Switched off{shop.offReason ? ` · ${shop.offReason}` : ''}</Tag>
        )}
      </div>

      <Panel className="mt-3 overflow-hidden">
        <table role="table" className="stack-table w-full border-collapse text-left">
          <caption className="sr-only">Settings for {shop.name}</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-line bg-sunken/60 text-[13px] text-ink-2">
              {['Setting', 'Value', 'Last changed'].map((heading) => (
                <th key={heading} role="columnheader" scope="col" className="px-4 py-2 font-medium">
                  {heading}
                </th>
              ))}
              <th role="columnheader" scope="col" className="px-4 py-2">
                <span className="sr-only">Edit</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-line">
            {SETTINGS.map((def) => {
              const revision = revisionOf(shop, def.key)
              const value = revision?.value ?? null
              const isEditing = editing === def.key
              return (
                <tr key={def.key} role="row" className="align-top max-sm:px-4 max-sm:py-3">
                  <th role="rowheader" scope="row" className="font-medium sm:w-44 sm:px-4 sm:py-3">
                    {def.label}
                  </th>
                  {isEditing ? (
                    <td role="cell" colSpan={3} className="max-sm:mt-2 sm:px-4 sm:py-2">
                      <EditForm
                        key={`${shop.id}-${def.key}`}
                        shop={shop}
                        def={def}
                        value={value}
                        onSave={(next) => {
                          onSave(shop.id, def.key, next)
                          close(def.key)
                        }}
                        onCancel={() => close(def.key)}
                      />
                    </td>
                  ) : (
                    <>
                      <td
                        role="cell"
                        className={cx('tabular-nums sm:px-4 sm:py-3', value === null && 'text-ink-3')}
                      >
                        {displayValue(def.key, value)}
                      </td>
                      <td role="cell" className="text-sm text-ink-3 sm:px-4 sm:py-3 sm:leading-6">
                        <span className="sm:hidden">Last changed: </span>
                        {lastChanged(revision, batches)}
                      </td>
                      <td role="cell" className="max-sm:mt-2 sm:px-4 sm:py-2 sm:text-right">
                        <Button
                          ref={(node) => {
                            if (node) editButtons.current.set(def.key, node)
                            else editButtons.current.delete(def.key)
                          }}
                          size="sm"
                          onClick={() => setEditing(def.key)}
                          aria-label={`Edit ${def.phrase} for ${shop.name}`}
                        >
                          <Icon name="pencil" />
                          Edit
                        </Button>
                      </td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  )
}

const FIELD = 'h-10 w-full min-w-0 rounded-lg border border-field bg-surface px-3 text-base text-ink sm:text-[15px]'

function EditForm({
  shop,
  def,
  value,
  onSave,
  onCancel,
}: {
  shop: Shop
  def: SettingDef
  value: string | null
  onSave: (value: string | null) => void
  onCancel: () => void
}) {
  const id = useId()
  const fieldRef = useRef<HTMLInputElement & HTMLSelectElement>(null)
  const [draft, setDraft] = useState(value ?? (def.kind === 'toggle' ? 'on' : ''))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fieldRef.current?.focus()
  }, [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const checked = checkValue(def.key, draft)
    if (!checked.ok) {
      setError(checked.message)
      fieldRef.current?.focus()
      return
    }
    onSave(checked.value)
  }

  const describedBy = cx(`${id}-hint`, error && `${id}-error`)
  const fieldLabel = `${def.label} for ${shop.name}`

  return (
    <form
      onSubmit={submit}
      noValidate
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
      className="max-w-xl"
    >
      <label htmlFor={id} className="sr-only">
        {fieldLabel}
      </label>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1">
          {def.kind === 'toggle' ? (
            <select
              id={id}
              ref={fieldRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-describedby={describedBy}
              className={FIELD}
            >
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          ) : (
            <input
              id={id}
              ref={fieldRef}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                setError(null)
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              autoComplete="off"
              className={cx(FIELD, error && 'border-problem')}
            />
          )}
        </div>
        <Button type="submit" variant="primary">
          Save
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
        {value !== null && (
          <Button variant="quiet" onClick={() => onSave(null)} aria-label={`Remove ${def.phrase} for ${shop.name}`}>
            Remove value
          </Button>
        )}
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
