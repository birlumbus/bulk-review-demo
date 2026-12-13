import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import type { Action } from '../domain/plan'
import { TOO_MANY, type Agent } from '../domain/types'
import { cx } from './primitives'

/**
 * The agent grid: one square per agent, grouped by region. What a square's
 * colour means is decided by the screen that shows the grid; the meanings used
 * across screens are named here so they stay the same everywhere.
 */

/** Squares per column. A phone's narrow layout uses more; the stylesheet decides which. */
const ROWS = 8
const ROWS_NARROW = 12

/** Four shades for how many instructions an agent applies on every reply, lightest for fewest. */
export const LOAD_SHADES = ['bg-load-1', 'bg-load-2', 'bg-load-3', 'bg-load-4'] as const

export function loadClass(load: number): string {
  if (load >= TOO_MANY) return 'bg-flag'
  return LOAD_SHADES[load >= 14 ? 3 : load >= 11 ? 2 : load >= 8 ? 1 : 0]
}

/** An agent that is not part of what is being shown. */
export const FAINT = 'bg-sunken'
/** An agent the batch takes to too many instructions on every reply. */
export const NEW_RING = 'outline-2 outline-offset-1 outline-flag'
/** An agent that was changed after a batch, which an undo of that batch leaves alone. */
export const KEPT_RING = 'outline-2 outline-offset-1 outline-ink'
/** The agent whose instructions are open. */
export const PICKED_RING = 'outline-2 outline-offset-1 outline-accent'
export const SWATCH = 'inline-block size-3 shrink-0 rounded-[3px]'

/**
 * One colour per kind of change. It is used for the change's mark and word in a
 * row, for the wording it brings or takes away, and for the agents it reaches
 * on the grid.
 */
export const VERB: Record<Action, { label: string; text: string; cell: string; soft: string; ring: string; bar: string }> = {
  add: {
    label: 'Add',
    text: 'text-apply',
    cell: 'bg-add',
    soft: 'bg-apply-soft',
    ring: 'bg-transparent shadow-[inset_0_0_0_2px_var(--color-add)]',
    bar: 'shadow-[inset_3px_0_0_var(--color-add)]',
  },
  update: {
    label: 'Update',
    text: 'text-accent',
    cell: 'bg-accent',
    soft: 'bg-accent-soft',
    ring: 'bg-transparent shadow-[inset_0_0_0_2px_var(--color-accent)]',
    bar: 'shadow-[inset_3px_0_0_var(--color-accent)]',
  },
  remove: {
    label: 'Remove',
    text: 'text-problem',
    cell: 'bg-remove',
    soft: 'bg-problem-soft',
    ring: 'bg-transparent shadow-[inset_0_0_0_2px_var(--color-remove)]',
    bar: 'shadow-[inset_3px_0_0_var(--color-remove)]',
  },
}

export interface Wave {
  /** Milliseconds between one column of squares changing and the next. 0 when nothing is moving. */
  stagger: number
  /** Whether squares also pop as the wave reaches them. */
  popping: boolean
}

const STILL: Wave = { stagger: 0, popping: false }

/** A wave across the grid, for when what it shows changes all at once. Does nothing if the person asked for reduced motion. */
export function useWave(): [Wave, (stagger: number, popping: boolean) => void] {
  const [wave, setWave] = useState<Wave>(STILL)
  const timer = useRef<number | undefined>(undefined)

  const start = useCallback((stagger: number, popping: boolean) => {
    if (typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    window.clearTimeout(timer.current)
    setWave({ stagger, popping })
    timer.current = window.setTimeout(() => setWave(STILL), 1700)
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])
  return [wave, start]
}

interface AgentGridProps {
  agents: readonly Agent[]
  /** What the grid shows, in words, for people who can't see it. */
  label: string
  cellClass: (agent: Agent) => string
  /** The card shown when the pointer is on an agent. */
  card?: (agent: Agent) => ReactNode
  onPoint?: (agent: Agent | null) => void
  onPick?: (agent: Agent) => void
  wave?: Wave
  /** Which agents pop when the wave is a popping one. */
  pops?: (agent: Agent) => boolean
  /** On a screen too narrow for full-size squares, keep the regions on one line and shrink the squares to fit. */
  fit?: boolean
}

interface Pointed {
  id: string
  x: number
  y: number
  below: boolean
}

export function AgentGrid({ agents, label, cellClass, card, onPoint, onPick, wave = STILL, pops, fit = false }: AgentGridProps) {
  const [pointed, setPointed] = useState<Pointed | null>(null)

  // Regions in the order they first appear, and each agent's place in the wave: left to right, then down.
  const regions = useMemo(() => {
    const byRegion = new Map<string, Agent[]>()
    for (const agent of agents) {
      const members = byRegion.get(agent.region)
      if (members) members.push(agent)
      else byRegion.set(agent.region, [agent])
    }
    let firstColumn = 0
    return [...byRegion].map(([region, members]) => {
      const start = firstColumn
      firstColumn += Math.ceil(members.length / ROWS) + 1
      return { region, members: members.map((agent, index) => ({ agent, order: start + Math.floor(index / ROWS) + (index % ROWS) * 0.6 })) }
    })
  }, [agents])

  // What the stylesheet needs to size the squares: how many columns there are, at either height.
  const shape = useMemo(() => {
    const columns = (rows: number) => regions.reduce((sum, { members }) => sum + Math.ceil(members.length / rows), 0)
    // The word the region names share, such as "Region ". Where room is short only the first label keeps it.
    const first = regions[0]?.region ?? ''
    const shared = first.slice(0, first.lastIndexOf(' ') + 1)
    const prefix = shared && regions.every(({ region }) => region.startsWith(shared)) ? shared : ''
    return { wide: columns(ROWS), narrow: columns(ROWS_NARROW), prefix }
  }, [regions])

  const point = (agent: Agent) => (event: MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const below = box.top < 190
    setPointed({
      id: agent.id,
      x: Math.min(Math.max(box.left + box.width / 2, 170), window.innerWidth - 170),
      y: below ? box.bottom : box.top,
      below,
    })
    onPoint?.(agent)
  }

  const leave = () => {
    setPointed(null)
    onPoint?.(null)
  }

  const pointedAgent = pointed ? agents.find((agent) => agent.id === pointed.id) : undefined

  return (
    <>
      <div className={fit ? 'agent-fit' : undefined}>
        <div
          role="img"
          aria-label={label}
          className={cx('agent-grid', fit && 'agent-grid-fit')}
          style={
            {
              '--stagger': `${wave.stagger}ms`,
              '--columns-8': shape.wide,
              '--columns-12': shape.narrow,
              '--regions': regions.length,
            } as CSSProperties
          }
          onMouseLeave={leave}
        >
          {regions.map(({ region, members }, index) => (
            <div key={region} aria-hidden="true" className="shrink-0">
              <p className="agent-region">
                {shape.prefix && <span className={index > 0 ? 'agent-region-prefix' : undefined}>{shape.prefix}</span>}
                {region.slice(shape.prefix.length)}
              </p>
              <div className="agent-cells">
                {members.map(({ agent, order }) => (
                  <span
                    key={agent.id}
                    onMouseEnter={point(agent)}
                    onClick={onPick ? () => onPick(agent) : undefined}
                    className={cx(
                      'agent-cell transition-[background-color,box-shadow,opacity,scale,outline-color] duration-300 hover:scale-125',
                      onPick && 'cursor-pointer',
                      cellClass(agent),
                      wave.popping && pops?.(agent) && 'cell-pop',
                    )}
                    style={{ ['--i' as string]: order, transitionDelay: 'calc(var(--i) * var(--stagger))' } as CSSProperties}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {card && pointed && pointedAgent && (
        <div
          role="tooltip"
          className={cx(
            'card pointer-events-none fixed z-30 w-max max-w-80 -translate-x-1/2 px-3 py-2.5 text-[13px] shadow-lg',
            !pointed.below && '-translate-y-full',
          )}
          style={{ left: pointed.x, top: pointed.below ? pointed.y + 8 : pointed.y - 8 }}
        >
          {card(pointedAgent)}
        </div>
      )}
    </>
  )
}

/** The first lines of an agent's card: its name, and its two counts, as they are or as a batch would leave them. */
export function AgentFacts({
  agent,
  load,
  total,
}: {
  agent: Agent
  load: { now: number; after?: number }
  total: { now: number; after?: number }
}) {
  const shownLoad = load.after ?? load.now
  const range = (value: { now: number; after?: number }) =>
    value.after !== undefined && value.after !== value.now ? `${value.now} → ${value.after}` : String(value.after ?? value.now)
  return (
    <>
      <p className="font-medium">
        {agent.name} <span className="font-normal text-ink-3">· {agent.region}</span>
      </p>
      <p className={cx('mt-1', shownLoad >= TOO_MANY ? 'font-medium text-ask' : 'text-ink-2')}>
        <span className="tabular-nums">{range(load)}</span> on every reply{shownLoad >= TOO_MANY ? ', too many' : ''}
      </p>
      <p className="text-ink-3">
        <span className="tabular-nums">{range(total)}</span> {total.after === 1 || (total.after === undefined && total.now === 1) ? 'instruction' : 'instructions'} in all
      </p>
    </>
  )
}

/** The key to the grid's shading, with how many agents have too many instructions on every reply. */
export function LoadLegend({ tooMany, children }: { tooMany: number; children?: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-2">
      <span className="font-medium text-ink">Instructions on every reply</span>
      <span className="inline-flex items-center gap-1.5 text-ink-3">
        Fewer
        {LOAD_SHADES.map((shade) => (
          <span key={shade} className={cx(SWATCH, shade)} />
        ))}
        more
      </span>
      <span className="inline-flex items-center gap-2">
        <span className={cx(SWATCH, 'bg-flag')} />
        {tooMany} with too many ({TOO_MANY} or more)
      </span>
      {children}
    </p>
  )
}

/** One more entry in the key: a square and what it stands for. */
export function LegendItem({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={cx(SWATCH, swatch)} />
      {children}
    </span>
  )
}
