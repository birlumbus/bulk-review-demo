import { applyBatch, editByHand, type Batch } from './apply'
import { readChangeFile } from './csv'
import { instructionKey } from './instructions'
import { planRows } from './plan'
import { EVERY_REPLY, type Agent, type Revision } from './types'
import { DAY_MS } from './undo'

/**
 * The demo's starting data. Everything is made up and named as a placeholder:
 * Company A, its regions (Region 1 to Region 6) and its branches (Branch 101
 * to Branch 647, where the first digit is the region). Each branch has one AI
 * agent that answers customers' messages, and each agent has its own list of
 * instructions. The company has no particular trade. Instructions are kept
 * short and plain, so a change to one is easy to read at a glance.
 *
 * The data is generated from a fixed seed, so it is the same on every load.
 */

export interface DemoData {
  agents: Agent[]
  /** Newest first. */
  batches: Batch[]
}

export const ORGANISATION = 'Company A'

/** Regions in the order the grid shows them, with how many branches each has. */
export const REGIONS: readonly (readonly [name: string, branches: number, usualLoad: number])[] = [
  ['Region 1', 62, 9.5],
  ['Region 2', 50, 11],
  ['Region 3', 64, 12.6],
  ['Region 4', 45, 9],
  ['Region 5', 68, 11.6],
  ['Region 6', 47, 10],
]

/** The region whose branches are trying the price wording the December file rolls out to everyone. */
const TRIAL_REGION = 'Region 2'

interface Entry {
  name: string
  text: string
  when: string
  /** The share of agents that have it. 1 is every agent. */
  share: number
}

const every = (name: string, text: string, share: number): Entry => ({ name, text, when: EVERY_REPLY, share })
const sometimes = (name: string, when: string, text: string, share: number): Entry => ({ name, text, when, share })

/** Instructions an agent applies on every reply. The first five are on every agent. */
const STANDING: readonly Entry[] = [
  every('Tone', 'Be friendly and plain.', 1),
  every('Reply length', 'Keep replies to three sentences.', 1),
  every('Refunds', 'Never promise a refund.', 1),
  every('Payments', 'Never ask for card numbers.', 1),
  every('Branch name', 'Use the branch’s name, not the company’s.', 1),
  every('Safety', 'If someone is at risk, give the emergency line first.', 0.9),
  every('Plain words', 'Use everyday words.', 0.8),
  every('Opening hours', 'Only give the saved opening hours.', 0.8),
  every('One question', 'Ask one question at a time.', 0.7),
  every('Promises', 'Don’t promise what isn’t confirmed.', 0.7),
  every('First names', 'Use the customer’s first name.', 0.7),
  every('Emoji', 'Don’t use emoji.', 0.6),
  every('Complaints', 'Apologise once and offer a call.', 0.6),
  every('Identity', 'Never claim to be a person.', 0.6),
  every('Competitors', 'Don’t mention competitors.', 0.5),
  every('Sign-off', 'Sign off with the branch’s name.', 0.5),
  every('Links', 'Only link to the branch’s website.', 0.5),
  every('Dates', 'Write dates in full.', 0.5),
  every('Language', 'Reply in the customer’s language.', 0.4),
  every('Staff names', 'Don’t name members of staff.', 0.4),
  every('Accounts', 'Only discuss an account with its holder.', 0.4),
]

/** Instructions that apply only when something comes up. */
const CONDITIONAL: readonly Entry[] = [
  sometimes('Contact number', 'When a booking is made', 'Ask for a contact number.', 1),
  sometimes('New customer form', 'Before a first visit', 'Send the new customer form.', 1),
  sometimes('Reminders', 'When a booking is confirmed', 'Say a reminder is sent three days before.', 1),
  sometimes('Cancellations', 'When a booking is confirmed', 'Say late cancellations may be charged.', 0.92),
  sometimes('New customers', 'When asked about joining', 'Offer a first visit.', 0.9),
  sometimes('Parking', 'When asked about parking', 'Say parking is free.', 0.8),
  sometimes('Same-day visits', 'When something is urgent', 'Offer a same-day visit.', 0.75),
  sometimes('Visit length', 'When a first visit is booked', 'Say a first visit takes 20 minutes.', 0.7),
  sometimes('Running late', 'When a customer is late', 'Ask the customer to call the branch.', 0.7),
  sometimes('Walk-ins', 'When asked about walk-ins', 'Say walk-ins are welcome.', 0.65),
  sometimes('Longer visits', 'When more time is needed', 'Offer a longer visit.', 0.6),
  sometimes('Records', 'When records are requested', 'Pass the request to the branch manager.', 0.6),
  sometimes('Missed booking', 'After a missed booking', 'Offer to rebook.', 0.6),
  sometimes('Membership', 'When asked about membership', 'Explain how to join.', 0.55),
  sometimes('Payment plans', 'When cost is a concern', 'Offer monthly payments.', 0.5),
  sometimes('Access', 'When asked about access', 'Describe the step-free entrance.', 0.5),
  sometimes('Follow-up', 'After a visit', 'Ask how the visit went.', 0.5),
  sometimes('Gift cards', 'When a gift card is mentioned', 'Ask for the gift card number.', 0.45),
  sometimes('Photos', 'When photos are offered', 'Say photos are welcome.', 0.4),
  sometimes('Referrals', 'When a referral is mentioned', 'Ask who referred the customer.', 0.4),
  sometimes('Consultations', 'When the customer is unsure', 'Offer a free consultation.', 0.35),
  sometimes('Lost property', 'When something is left behind', 'Say lost property is kept for 30 days.', 0.3),
  sometimes('Student discount', 'When asked about student discount', 'Offer 10% off with a student card.', 0.2),
]

/** Wording a few branches wrote for themselves, which a company-wide update should not overwrite silently. */
const OWN_REFUND_WORDING = [
  ['Never promise a refund. Offer a call instead.', 8],
  ['Don’t promise refunds or compensation.', 4],
] as const
const NO_PARKING = 'Say there is no parking.'

/** The wording on trial. */
const PRICE_LIST: Entry = sometimes('Price list', 'When a price is asked for', 'Send the price list.', 0.4)

/** A small fixed random source, so the data is identical on every load. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

function baseAgents(at: number): Agent[] {
  const random = seeded(-605775950)
  const core = STANDING.filter((entry) => entry.share === 1)
  const optional = STANDING.filter((entry) => entry.share < 1)
  const agents: Agent[] = []

  REGIONS.forEach(([region, branches, usualLoad], regionIndex) => {
    for (let branch = 1; branch <= branches; branch++) {
      // The first digit is the region, the other two the branch within it.
      const number = `${regionIndex + 1}${String(branch).padStart(2, '0')}`
      const instructions: Record<string, Revision> = {}
      const give = (entry: Entry, text = entry.text) => {
        instructions[instructionKey(entry.name)] = {
          name: entry.name,
          value: { text, when: entry.when },
          source: { kind: 'seed' },
          at,
        }
      }

      // How many instructions this agent applies on every reply: around the region's usual number.
      const spread = (random() + random() + random() - 1.5) * 5.2
      const load = Math.min(16, Math.max(core.length, Math.round(usualLoad + spread)))
      core.forEach((entry) => give(entry))
      // The more widely used an instruction is, the more likely this agent has it.
      const ranked = optional
        .map((entry) => ({ entry, rank: random() ** (1 / entry.share) }))
        .sort((a, b) => b.rank - a.rank)
      ranked.slice(0, load - core.length).forEach(({ entry }) => give(entry))

      for (const entry of CONDITIONAL) {
        if (random() >= entry.share) continue
        give(entry, entry.name === 'Parking' && random() < 0.16 ? NO_PARKING : entry.text)
      }
      if (region === TRIAL_REGION && random() < PRICE_LIST.share) give(PRICE_LIST)

      agents.push({ id: `branch-${number}`, name: `Branch ${number}`, region, instructions })
    }
  })

  // A few branches have their own wording for refunds, and a few already carry too many standing instructions.
  const picks = shuffled(agents, random)
  let pick = 0
  for (const [text, branches] of OWN_REFUND_WORDING) {
    for (let i = 0; i < branches; i++) {
      const agent = picks[pick++]!
      const key = instructionKey('Refunds')
      agent.instructions = { ...agent.instructions, [key]: { ...agent.instructions[key]!, value: { text, when: EVERY_REPLY } } }
    }
  }
  for (const load of [17, 17, 18, 17, 19]) {
    const agent = picks[pick++]!
    const instructions = { ...agent.instructions }
    let has = Object.values(instructions).filter((revision) => revision.value?.when === EVERY_REPLY).length
    for (const entry of optional) {
      if (has >= load) break
      const key = instructionKey(entry.name)
      if (instructions[key]) continue
      instructions[key] = { name: entry.name, value: { text: entry.text, when: entry.when }, source: { kind: 'seed' }, at }
      has++
    }
    agent.instructions = instructions
  }

  return agents
}

const AUTUMN_OFFER = `action,instruction,text,when,agents
add,Autumn discount,Mention 15% off until 30 November.,When asked about membership,Region 5; Region 6
update,Membership,Explain how to join and how to cancel.,,Region 5; Region 6
`

const REMINDER_WORDING = `action,instruction,text,replaces,agents
update,Reminders,Say a reminder is sent two days before.,Say a reminder is sent three days before.,all
update,Running late,Ask the customer to call if more than 10 minutes late.,,Region 2
`

/** The two branches whose reminder wording someone changed by hand after the reminder batch. */
export const HAND_EDITED = ['Branch 202', 'Branch 407'] as const
const HAND_WORDING = 'Say a reminder is sent the day before, by text.'

function seedBatch(agents: Agent[], id: string, fileName: string, text: string, at: number) {
  const read = readChangeFile(fileName, text)
  if (!read.ok) throw new Error(read.error)
  return applyBatch(agents, planRows(read.file.rows, agents), { id, fileName, at })
}

export function createSeed(now: number): DemoData {
  const autumn = seedBatch(baseAgents(now - 200 * DAY_MS), 'seed-autumn-offer', 'autumn-offer.csv', AUTUMN_OFFER, now - 41 * DAY_MS)
  const reminders = seedBatch(autumn.agents, 'seed-reminder-wording', 'reminder-wording.csv', REMINDER_WORDING, now - 12 * DAY_MS)
  // Three days ago someone reworded the reminder at two branches by hand, after the batch.
  let agents = reminders.agents
  for (const name of HAND_EDITED) {
    const agent = agents.find((each) => each.name === name)
    if (!agent) throw new Error(`The seed has no branch called ${name}.`)
    agents = editByHand(
      agents,
      agent.id,
      instructionKey('Reminders'),
      'Reminders',
      { text: HAND_WORDING, when: 'When a booking is confirmed' },
      now - 3 * DAY_MS,
    )
  }
  return { agents, batches: [reminders.batch, autumn.batch] }
}
