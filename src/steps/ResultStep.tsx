import { useEffect, useMemo, type ReactNode } from 'react'
import type { Batch } from '../domain/apply'
import { count, formatDate, formatDateTime } from '../domain/format'
import type { Agent } from '../domain/types'
import { undoDeadline } from '../domain/undo'
import { FleetGrid } from '../ui/FleetGrid'
import { useWave } from '../ui/grid'
import { Button, Panel } from '../ui/primitives'
import { leftOutText } from './ConfirmStep'

interface ResultStepProps {
  agents: readonly Agent[]
  batch: Batch
  onHistory: () => void
  onAnother: () => void
}

export function ResultStep({ agents, batch, onHistory, onAnother }: ResultStepProps) {
  const { leftOut } = batch
  const leftOutTotal = leftOut.problems + leftOut.needsInput + leftOut.excluded + leftOut.noChange
  const flagged = batch.rows.filter((row) => row.risks.length > 0).length
  const perAgent = useMemo(() => {
    const changes = new Map<string, number>()
    for (const change of batch.changes) changes.set(change.agentId, (changes.get(change.agentId) ?? 0) + 1)
    return changes
  }, [batch])

  // The agents the batch changed pop in a wave across the grid, once, as the screen opens.
  const [wave, startWave] = useWave()
  useEffect(() => startWave(16, true), [startWave])

  return (
    <div>
      <p className="text-[13px] text-ink-3">
        <span className="font-mono font-medium text-ink">{batch.fileName}</span> · {formatDateTime(batch.appliedAt)}
      </p>

      <FleetGrid
        agents={agents}
        className="mt-4"
        wave={wave}
        pops={(agent) => perAgent.has(agent.id)}
        dim={(agent) => !perAgent.has(agent.id)}
        note={(agent) => {
          const changed = perAgent.get(agent.id)
          return changed ? `${count(changed, 'instruction')} changed by this batch` : 'Not changed by this batch'
        }}
      />

      <Panel className="mt-4">
        <dl className="divide-y divide-line">
          <Fact term="Applied">
            {count(batch.rows.length, 'row')}, changing {count(batch.changes.length, 'instruction')} on {count(perAgent.size, 'agent')}
            {flagged > 0 ? `, ${flagged} flagged` : ''}
          </Fact>
          <Fact term="Left out">{leftOutTotal === 0 ? 'Nothing' : `${count(leftOutTotal, 'row')}: ${leftOutText(leftOut)}`}</Fact>
          <Fact term="Undo">Until {formatDate(undoDeadline(batch))}</Fact>
        </dl>
      </Panel>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button variant="primary" onClick={onHistory}>
          See history
        </Button>
        <Button onClick={onAnother}>Review another file</Button>
      </div>
    </div>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="px-4 py-2.5 sm:flex sm:gap-4">
      <dt className="shrink-0 text-ink-3 sm:w-28">{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}
