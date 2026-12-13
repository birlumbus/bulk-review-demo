/** Who last wrote an instruction. Undo uses this to tell its own writes from later ones. */
export type Source =
  | { kind: 'seed' }
  | { kind: 'hand' }
  | { kind: 'batch'; batchId: string }

/** What an instruction says, and when the agent applies it. */
export interface Wording {
  text: string
  when: string
}

/** One saved state of one instruction, with who wrote it and when. A null value means "removed". */
export interface Revision {
  /** The instruction's name as people see it, kept on the record so a removed instruction still has one. */
  name: string
  value: Wording | null
  source: Source
  at: number
}

export interface Agent {
  id: string
  /** The branch the agent answers for. */
  name: string
  region: string
  /** Keyed by the instruction's name in loose form, so "Price list" and "price-list" are one instruction. */
  instructions: Readonly<Record<string, Revision>>
}

/** The "when" of an instruction that applies to everything the agent says. */
export const EVERY_REPLY = 'Every reply'

/** From this many instructions on every reply, an agent has too many to follow reliably. */
export const TOO_MANY = 17

export function revisionOf(agent: Agent, key: string): Revision | null {
  return agent.instructions[key] ?? null
}

export function wordingOf(agent: Agent, key: string): Wording | null {
  return agent.instructions[key]?.value ?? null
}

export function sameWording(a: Wording | null, b: Wording | null): boolean {
  if (a === null || b === null) return a === b
  return a.text === b.text && a.when === b.when
}

/** How many instructions the agent applies on every reply. */
export function loadOf(agent: Agent): number {
  let load = 0
  for (const key in agent.instructions) {
    if (agent.instructions[key]?.value?.when === EVERY_REPLY) load++
  }
  return load
}

/** How many instructions the agent has. */
export function totalOf(agent: Agent): number {
  let total = 0
  for (const key in agent.instructions) {
    if (agent.instructions[key]?.value) total++
  }
  return total
}

export interface Write {
  agentId: string
  key: string
  /** A null revision clears the record, as if the instruction had never been saved. */
  revision: Revision | null
}

/** Returns new agent data with the given instruction records replaced. Agents that get no write are reused as they are. */
export function writeRevisions(agents: readonly Agent[], writes: readonly Write[]): Agent[] {
  const byAgent = new Map<string, Write[]>()
  for (const write of writes) {
    const list = byAgent.get(write.agentId)
    if (list) list.push(write)
    else byAgent.set(write.agentId, [write])
  }
  return agents.map((agent) => {
    const own = byAgent.get(agent.id)
    if (!own) return agent
    const instructions = { ...agent.instructions }
    for (const { key, revision } of own) {
      if (revision) instructions[key] = revision
      else delete instructions[key]
    }
    return { ...agent, instructions }
  })
}
