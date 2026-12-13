import type { FileRow } from './csv'
import { instructionKey } from './instructions'
import { EVERY_REPLY, type Agent, type Revision } from './types'

/** Helpers for tests. Not used by the app. */

/** An instruction as a test writes it: its wording, or its wording and when it applies. */
export type TestInstruction = string | readonly [text: string, when: string]

/** Builds an agent. An instruction given as text alone applies on every reply. */
export function makeAgent(name: string, region: string, instructions: Record<string, TestInstruction> = {}, at = 0): Agent {
  const saved: Record<string, Revision> = {}
  for (const [instruction, given] of Object.entries(instructions)) {
    const [text, when] = typeof given === 'string' ? [given, EVERY_REPLY] : given
    saved[instructionKey(instruction)] = { name: instruction, value: { text, when }, source: { kind: 'seed' }, at }
  }
  return { id: name.toLowerCase().replace(/\s+/g, '-'), name, region, instructions: saved }
}

/** An agent with this many made-up instructions on every reply, for tests about the limit. */
export function makeLoadedAgent(name: string, region: string, load: number, extra: Record<string, TestInstruction> = {}): Agent {
  const standing: Record<string, TestInstruction> = {}
  for (let i = 1; i <= load; i++) standing[`Rule ${i}`] = `Standing rule number ${i}.`
  return makeAgent(name, region, { ...standing, ...extra })
}

/** Builds file rows from short tuples. Row numbers start at 2, as they would under a header row. */
export function makeRows(...rows: Partial<Omit<FileRow, 'line'>>[]): FileRow[] {
  return rows.map((row, index) => ({
    line: index + 2,
    action: '',
    instruction: '',
    text: '',
    when: '',
    replaces: '',
    agents: '',
    note: '',
    ...row,
  }))
}
