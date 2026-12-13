import { useMemo, type ReactNode } from 'react'
import { TOO_MANY, loadOf, totalOf, type Agent } from '../domain/types'
import { AgentFacts, AgentGrid, LoadLegend, loadClass, type Wave } from './grid'
import { cx } from './primitives'

interface FleetGridProps {
  agents: readonly Agent[]
  /** An extra class for some agents, such as a ring. */
  mark?: (agent: Agent) => string | false | undefined
  /** Agents to fade because what is shown is not about them. */
  dim?: (agent: Agent) => boolean
  /** Entries to add to the key, for whatever "mark" means. */
  legend?: ReactNode
  /** A line to add to an agent's card. */
  note?: (agent: Agent) => ReactNode
  onPick?: (agent: Agent) => void
  wave?: Wave
  pops?: (agent: Agent) => boolean
  className?: string
}

/** The grid as the agents are now: each square shaded by how many instructions the agent applies on every reply. */
export function FleetGrid({ agents, mark, dim, legend, note, onPick, wave, pops, className }: FleetGridProps) {
  const loads = useMemo(() => new Map(agents.map((agent) => [agent.id, loadOf(agent)])), [agents])
  const tooMany = useMemo(() => [...loads.values()].filter((load) => load >= TOO_MANY).length, [loads])
  const regions = useMemo(() => new Set(agents.map((agent) => agent.region)).size, [agents])

  return (
    <section aria-label="Agents" className={cx('card grid-panel', className)}>
      <div className="grid-head flex min-h-8 flex-wrap items-center text-[13px]">
        <LoadLegend tooMany={tooMany}>{legend}</LoadLegend>
      </div>
      <AgentGrid
        agents={agents}
        label={`${agents.length} agents in ${regions} regions, shaded by how many instructions each applies on every reply. ${tooMany} have too many.`}
        cellClass={(agent) => cx(loadClass(loads.get(agent.id) ?? 0), mark?.(agent), dim?.(agent) && 'opacity-30')}
        card={(agent) => {
          const extra = note?.(agent)
          return (
            <>
              <AgentFacts agent={agent} load={{ now: loads.get(agent.id) ?? 0 }} total={{ now: totalOf(agent) }} />
              {extra && <p className="mt-2 border-t border-line pt-2 text-ink-2">{extra}</p>}
            </>
          )
        }}
        onPick={onPick}
        wave={wave}
        pops={pops}
        // Where squares are picked by hand they keep their full size.
        fit={!onPick}
      />
    </section>
  )
}
