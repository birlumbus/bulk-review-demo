import { useMemo, useState } from 'react'
import { count } from '../domain/format'
import { fleetLoad, pushedOver, type Effect, type PlannedRow, type Projection } from '../domain/plan'
import { EVERY_REPLY, totalOf, type Agent } from '../domain/types'
import { AgentFacts, AgentGrid, FAINT, LegendItem, LoadLegend, NEW_RING, VERB, loadClass, useWave } from '../ui/grid'
import { cx } from '../ui/primitives'

interface PlanGridProps {
  agents: readonly Agent[]
  plan: readonly PlannedRow[]
  loads: ReadonlyMap<string, Projection>
  /** The row whose agents the grid picks out, from pointing at the row or from pinning it. */
  active: PlannedRow | null
  /** True when the active row is pinned, so there is something to clear. */
  pinned: boolean
  onUnpin: () => void
  /** Within the active row, the agents one question is about. */
  spot?: ReadonlySet<string> | null
  onPoint?: (agent: Agent | null) => void
}

const raises = (effect: Effect) => effect.after?.when === EVERY_REPLY && effect.before?.when !== EVERY_REPLY

/** What a row does to the agents it changes, to follow "N agents". */
function effectText(row: PlannedRow, one: boolean): string {
  if (row.action === 'remove') return one ? 'loses this instruction' : 'lose this instruction'
  if (row.risks.some((flag) => flag.risk === 'every-reply')) {
    return one ? 'starts applying this on every reply' : 'start applying this on every reply'
  }
  if (row.action === 'add') return one ? 'gets this instruction' : 'get this instruction'
  if (row.before && row.after && row.before.text === row.after.text) {
    return one ? 'changes when this applies' : 'change when this applies'
  }
  return one ? 'gets the new wording' : 'get the new wording'
}

/**
 * The grid for a batch that has not been applied. At rest it shows every
 * agent's every-reply count, today or as the batch would leave it. With a row
 * active it shows that row's footprint: the agents it changes, in the colour of
 * its verb. It is drawn in two parts, a key and the squares, so that on a phone
 * the squares can stay on screen alone.
 */
export function PlanGrid({ agents, plan, loads, active, pinned, onUnpin, spot, onPoint }: PlanGridProps) {
  const [view, setView] = useState<'now' | 'after'>('after')
  const [wave, startWave] = useWave()
  const fleet = useMemo(() => fleetLoad(loads), [loads])
  const effects = useMemo(() => new Map(active?.effects.map((effect) => [effect.agentId, effect])), [active])
  const verb = active?.action ? VERB[active.action] : null

  const show = (next: 'now' | 'after') => {
    if (next !== view) startWave(8, false)
    onUnpin()
    setView(next)
  }

  const cellClass = (agent: Agent): string => {
    const load = loads.get(agent.id)
    if (!load) return FAINT
    if (active) {
      const effect = effects.get(agent.id)
      if (!effect || !verb) return FAINT
      if (spot) return spot.has(agent.id) ? verb.ring : FAINT
      if (effect.kind === 'change') return raises(effect) && pushedOver(load) ? 'bg-flag' : verb.cell
      if (effect.kind === 'ask') return verb.ring
      return FAINT
    }
    return cx(loadClass(view === 'after' ? load.after : load.now), view === 'after' && pushedOver(load) && NEW_RING)
  }

  const card = (agent: Agent) => {
    const load = loads.get(agent.id) ?? { now: 0, after: 0 }
    const touching = plan
      .filter((row) => !row.excluded && (row.outcome === 'will-apply' || row.outcome === 'needs-input'))
      .map((row) => ({ row, effect: row.effects.find((each) => each.agentId === agent.id) }))
      .filter(({ effect }) => effect?.kind === 'change' || effect?.kind === 'ask')
    let total = totalOf(agent)
    const totalNow = total
    for (const { row, effect } of touching) {
      if (row.outcome !== 'will-apply' || effect?.kind !== 'change') continue
      if (!effect.before) total++
      if (!effect.after) total--
    }
    return (
      <>
        <AgentFacts agent={agent} load={load} total={{ now: totalNow, after: total }} />
        <div className="mt-2 border-t border-line pt-2">
          {touching.length === 0 ? (
            <p className="text-ink-3">No change in this batch</p>
          ) : (
            touching.map(({ row, effect }) => {
              const waiting = effect?.kind === 'ask' || row.outcome === 'needs-input'
              return (
                <p key={row.line} className="text-ink-2">
                  <span className={cx('font-medium', waiting ? 'text-ask' : VERB[row.action!].text)}>
                    {waiting ? 'Needs input' : VERB[row.action!].label}
                  </span>{' '}
                  · {row.name}
                </p>
              )
            })
          )}
        </div>
      </>
    )
  }

  const changed = active?.counts.change ?? 0
  const asking = active?.counts.ask ?? 0
  const over = active?.risks.find((flag) => flag.risk === 'too-many')?.agents ?? 0
  const shownTooMany = view === 'after' ? fleet.after : fleet.now
  const label = active
    ? `Row ${active.line} changes ${count(changed, 'agent')} of ${agents.length}.`
    : `${count(agents.length, 'agent')} in ${count(new Set(agents.map((agent) => agent.region)).size, 'region')}. ` +
      (view === 'after'
        ? `After this batch, ${shownTooMany} have too many instructions on every reply, ${fleet.pushed} of them because of it.`
        : `Today, ${shownTooMany} have too many instructions on every reply.`)

  const caption =
    active && verb ? (
      <>
        {spot ? (
          <LegendItem swatch={verb.ring}>
            <span className="font-medium">{count(spot.size, 'agent')} with this wording</span>
          </LegendItem>
        ) : active.effects.length === 0 ? (
          <span className="font-medium">
            {active.outcome === 'problem' ? 'This row can’t be used, so it reaches no agents.' : 'This row’s agents aren’t known until it has an answer.'}
          </span>
        ) : changed === 0 && asking === 0 ? (
          <span className="font-medium">No agent changes.</span>
        ) : (
          <>
            {changed > 0 && (
              <LegendItem swatch={verb.cell}>
                <span className="font-medium">
                  {count(changed, 'agent')} {effectText(active, changed === 1)}
                </span>
              </LegendItem>
            )}
            {over > 0 && (
              <LegendItem swatch="bg-flag">
                <span className="text-ink-2">{over} of them would then have too many</span>
              </LegendItem>
            )}
            {asking > 0 && (
              <LegendItem swatch={verb.ring}>
                <span className="text-ink-2">
                  {asking} {asking === 1 ? 'has' : 'have'} other wording
                </span>
              </LegendItem>
            )}
          </>
        )}
        {pinned && (
          <button type="button" onClick={onUnpin} className="rounded text-ink-3 underline underline-offset-2 hover:text-ink">
            Show all agents
          </button>
        )}
      </>
    ) : null

  return (
    <section aria-label="Agents" className="card grid-panel grid-split">
      <div className="grid-head flex min-h-8 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px]">
        {caption && (
          <p className="flex flex-wrap items-center gap-x-5 gap-y-1 max-sm:hidden" aria-live="off">
            {caption}
          </p>
        )}
        <div className={cx(caption && 'sm:hidden')}>
          <LoadLegend tooMany={shownTooMany}>
            {view === 'after' && fleet.pushed > 0 && <LegendItem swatch={cx('bg-flag', NEW_RING)}>{fleet.pushed} because of this batch</LegendItem>}
          </LoadLegend>
        </div>
        <div role="group" aria-label="Show the agents" className="inline-flex rounded-md border border-line-strong p-0.5">
          {(['now', 'after'] as const).map((option) => {
            const on = view === option && !active
            return (
              <button
                key={option}
                type="button"
                aria-pressed={on}
                onClick={() => show(option)}
                className={cx('rounded px-2.5 py-1 transition-colors', on ? 'bg-sunken font-medium text-ink' : 'text-ink-3 hover:text-ink')}
              >
                {option === 'now' ? 'Now' : 'After this batch'}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid-body">
        {/* On a phone the key above scrolls away and the squares stay, so the caption for a row sits with them. */}
        <p className="mb-1.5 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px] sm:hidden" aria-live="off">
          {caption ?? <span className="text-ink-3">Tap a row’s agent count to see its agents here.</span>}
        </p>
        <AgentGrid agents={agents} label={label} cellClass={cellClass} card={card} onPoint={onPoint} wave={wave} fit />
      </div>
    </section>
  )
}
