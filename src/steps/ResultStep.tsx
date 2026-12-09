import type { ReactNode } from 'react'
import type { Batch } from '../domain/apply'
import { count, formatDate, formatDateTime } from '../domain/format'
import { undoDeadline } from '../domain/undo'
import { Button, Icon, Panel } from '../ui/primitives'
import { leftOutText } from './ConfirmStep'

interface ResultStepProps {
  batch: Batch
  onRecent: () => void
  onShops: () => void
  onAnother: () => void
}

export function ResultStep({ batch, onRecent, onShops, onAnother }: ResultStepProps) {
  const { leftOut } = batch
  const leftOutTotal = leftOut.problems + leftOut.needsInput + leftOut.excluded + leftOut.noChange
  const shops = new Set(batch.changes.map((change) => change.shopId)).size
  const flagged = batch.changes.filter((change) => change.risks.length > 0).length

  return (
    <div>
      <Panel className="overflow-hidden">
        <div className="flex items-start gap-3 border-b border-line p-4">
          <span className="mt-0.5 inline-grid size-7 shrink-0 place-items-center rounded-full bg-apply-soft text-apply">
            <Icon name="check" />
          </span>
          <div>
            <p className="font-semibold">
              {count(batch.changes.length, 'change')} saved from <span className="font-mono text-sm">{batch.fileName}</span>
            </p>
            <p className="text-sm text-ink-3">Applied on {formatDateTime(batch.appliedAt)}</p>
          </div>
        </div>
        <dl className="divide-y divide-line">
          <Fact term="Applied">
            {count(batch.changes.length, 'change')} across {count(shops, 'shop')}
            {flagged > 0 ? `, including ${flagged} that ${flagged === 1 ? 'was' : 'were'} flagged` : ''}.
          </Fact>
          <Fact term="Left out">
            {leftOutTotal === 0
              ? 'Nothing. Every row of the file was applied.'
              : `${count(leftOutTotal, 'row')}: ${leftOutText(leftOut)}.`}
          </Fact>
          <Fact term="Undo">
            Available until {formatDate(undoDeadline(batch))}. A value that someone edits after this batch is skipped by
            undo, so the newer edit is kept.
          </Fact>
        </dl>
      </Panel>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button variant="primary" onClick={onRecent}>
          See recent changes
        </Button>
        <Button onClick={onShops}>See shop settings</Button>
        <Button variant="quiet" onClick={onAnother}>
          Review another file
        </Button>
      </div>
    </div>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="px-4 py-3 sm:flex sm:gap-4">
      <dt className="shrink-0 text-sm font-medium text-ink-2 sm:w-28 sm:pt-px">{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}
