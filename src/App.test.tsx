// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { readChangeFile } from './domain/csv'
import { planRows } from './domain/plan'
import { SAMPLES } from './domain/samples'
import { createSeed } from './domain/seed'

beforeEach(() => {
  window.location.hash = ''
  // jsdom has no layout, so it leaves scrolling unimplemented.
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(cleanup)

// Every screen draws 336 agents, which jsdom does slowly.
const SLOW = 30_000

const groupCount = (label: string) =>
  within(screen.getByRole('navigation', { name: 'Row groups' })).getByText(new RegExp(`^${label}$`)).parentElement!

describe('reviewing a batch', () => {
  it(
    'goes from a sample file to an applied batch, with answers, an exclusion and flagged rows',
    async () => {
      const user = userEvent.setup()
      render(<App />)

      await user.click(screen.getByRole('button', { name: 'Review december-changes.csv' }))

      // Preview: focus moves to the new heading, and every row is in one of four groups.
      expect(screen.getByRole('heading', { name: 'Preview' })).toHaveFocus()
      expect(groupCount('Problems')).toHaveTextContent('2')
      expect(groupCount('Needs input')).toHaveTextContent('3')
      expect(groupCount('Will apply')).toHaveTextContent('4')
      expect(groupCount('No change')).toHaveTextContent('1')
      expect(screen.getByText(/4 rows ready to confirm, changing 318 agents\./)).toBeInTheDocument()

      // Missing wording: an empty answer is refused with a reason, a real one is accepted.
      const wording = screen.getByRole('textbox', { name: 'Wording for Vouchers' })
      await user.click(wording)
      await user.keyboard('{Enter}')
      expect(wording).toBeInvalid()
      expect(screen.getByRole('alert')).toHaveTextContent('The wording is needed.')
      expect(wording).toHaveFocus()
      await user.type(wording, 'Ask for the voucher code.{Enter}')
      expect(screen.getByRole('status')).toHaveTextContent('Row 10 will now apply to 45 agents.')
      expect(screen.getByRole('heading', { name: /Needs input/ })).toHaveFocus()

      // Agents whose wording is not what the file expected: each wording is answered on its own.
      await user.click(screen.getByRole('button', { name: 'Replace this wording on 8 agents, row 3' }))
      expect(screen.getByRole('status')).toHaveTextContent(
        'Row 3 still needs input. 4 agents have other wording than the file expected.',
      )
      await user.click(screen.getByRole('button', { name: 'Keep this wording on 4 agents, row 3' }))
      expect(screen.getByRole('status')).toHaveTextContent('Row 3 will now apply to 332 agents.')

      // A branch number with a digit missing, and a row the person leaves out.
      await user.click(screen.getByRole('radio', { name: /Branch 161/ }))
      await user.click(screen.getByRole('button', { name: 'Use this choice for row 6' }))
      expect(screen.getByRole('status')).toHaveTextContent('Row 6 will now apply to 1 agent.')
      await user.click(screen.getByRole('button', { name: 'Exclude row 7' }))
      expect(screen.getByRole('button', { name: 'Include row 7 again' })).toHaveFocus()

      expect(groupCount('Needs input')).toHaveTextContent('0')
      expect(screen.getByText(/6 rows ready to confirm, changing 336 agents\./)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Continue' }))

      // Confirmation: one table row per file row, flagged rows first, removed wording struck through.
      expect(screen.getByRole('heading', { name: 'Confirm' })).toHaveFocus()
      const table = screen.getByRole('table', { name: /Rows to apply/ })
      const rows = within(table).getAllByRole('row')
      expect(rows).toHaveLength(1 + 6)
      expect(rows[1]).toHaveTextContent('Cancellations')
      expect(rows[1]).toHaveTextContent('Applies on every reply')
      expect(rows[1]).toHaveTextContent('9 agents would have too many')
      expect(rows[2]).toHaveTextContent('Removes an instruction')
      expect(within(rows[2]!).getByText('Mention 15% off until 30 November.').closest('del')).not.toBeNull()

      // Flagged rows have to be acknowledged before the batch can be applied.
      await user.click(screen.getByRole('button', { name: 'Apply to 336 agents' }))
      const acknowledge = screen.getByRole('checkbox', { name: 'I have checked the 2 flagged rows' })
      expect(acknowledge).toHaveFocus()
      expect(screen.getByRole('alert')).toHaveTextContent('Tick this box')
      await user.keyboard(' ')
      await user.click(screen.getByRole('button', { name: 'Apply to 336 agents' }))

      // Result.
      expect(screen.getByRole('heading', { name: 'Batch applied' })).toHaveFocus()
      expect(screen.getByRole('status')).toHaveTextContent('december-changes.csv applied to 336 agents.')
      expect(screen.getByText('6 rows, changing 931 instructions on 336 agents, 2 flagged')).toBeInTheDocument()
      expect(screen.getByText('4 rows: 2 problems, 1 excluded by you and 1 with no change')).toBeInTheDocument()
    },
    SLOW,
  )

  it(
    'asks which row to use when two rows give the same agents different wording',
    async () => {
      const user = userEvent.setup()
      render(<App />)

      await user.click(screen.getByRole('button', { name: 'Review christmas-closure.csv' }))
      expect(groupCount('Needs input')).toHaveTextContent('2')
      expect(screen.getByText('Row 4 gives the same 64 agents different wording for this instruction.')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Use row 4 and exclude row 3' }))
      expect(screen.getByRole('status')).toHaveTextContent('Row 4 will be used. Row 3 is excluded.')
      expect(groupCount('Needs input')).toHaveTextContent('0')
      expect(groupCount('Will apply')).toHaveTextContent('3')
    },
    SLOW,
  )

  it(
    'reports a file it cannot read, and opens one it can',
    async () => {
      const user = userEvent.setup()
      render(<App />)
      const upload = screen.getByLabelText('Choose a CSV file')

      await user.upload(upload, new File(['instruction,text\nTone,Be brief.\n'], 'bad.csv', { type: 'text/csv' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'bad.csv could not be read. The first row needs columns called action and agents. It has: instruction and text.',
      )

      await user.upload(
        upload,
        new File(
          ['action,instruction,text,when,agents\nadd,Late arrivals,Ask the customer to call ahead.,When a customer is late,Region 1\n'],
          'mine.csv',
          { type: 'text/csv' },
        ),
      )
      expect(await screen.findByRole('heading', { name: 'Preview' })).toBeInTheDocument()
      expect(groupCount('Will apply')).toHaveTextContent('1')
      expect(screen.getByText(/1 row ready to confirm, changing 62 agents\./)).toBeInTheDocument()
    },
    SLOW,
  )
})

describe('undoing a batch', () => {
  it(
    'skips instructions that were edited by hand after the batch, and says which and why',
    async () => {
      const user = userEvent.setup()
      render(<App />)

      await user.click(screen.getByRole('link', { name: 'History' }))
      await user.click(await screen.findByRole('button', { name: 'Undo reminder-wording.csv' }))

      // The confirmation says what will happen before anything changes.
      const confirm = screen.getByRole('group', { name: 'Undo reminder-wording.csv?' })
      expect(confirm).toHaveFocus()
      expect(confirm).toHaveTextContent('363 instructions on 334 agents will go back to what they were before this batch.')
      expect(confirm).toHaveTextContent('2 instructions will be skipped, because they were changed after this batch:')
      expect(confirm).toHaveTextContent(
        /Branch 202, Reminders: edited by hand on .+\. It stays as “Say a reminder is sent the day before, by text\.”/,
      )

      await user.click(within(confirm).getByRole('button', { name: 'Undo 363 changes' }))

      expect(screen.getByRole('status')).toHaveTextContent(
        'reminder-wording.csv undone. 363 instructions put back, 2 skipped because of later changes.',
      )
      expect(screen.getAllByText(/It was kept as/)).toHaveLength(2)
      expect(screen.queryByRole('button', { name: 'Undo reminder-wording.csv' })).not.toBeInTheDocument()
    },
    SLOW,
  )

  it(
    'does not offer undo for a batch older than 30 days',
    async () => {
      const user = userEvent.setup()
      render(<App />)

      await user.click(screen.getByRole('link', { name: 'History' }))

      expect(await screen.findByText(/Undo ended on/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Undo autumn-offer.csv' })).not.toBeInTheDocument()
    },
    SLOW,
  )

  it(
    'keeps a later edit made on the Agents screen when a new batch is undone',
    async () => {
      // Two agents the sample file changes, worked out from the same starting data the app uses.
      const sample = SAMPLES.find((each) => each.name === 'new-customer-wording.csv')!
      const read = readChangeFile(sample.name, sample.text)
      if (!read.ok) throw new Error(read.error)
      const seed = createSeed(Date.now())
      const [edited, other] = planRows(read.file.rows, seed.agents)[0]!
        .effects.filter((effect) => effect.kind === 'change')
        .map((effect) => seed.agents.find((agent) => agent.id === effect.agentId)!.name)

      const user = userEvent.setup()
      render(<App />)

      // Apply a batch with nothing to answer and nothing flagged.
      await user.click(screen.getByRole('button', { name: 'Review new-customer-wording.csv' }))
      await user.click(screen.getByRole('button', { name: 'Continue' }))
      await user.click(screen.getByRole('button', { name: /^Apply to \d+ agents$/ }))
      expect(screen.getByRole('heading', { name: 'Batch applied' })).toBeInTheDocument()

      // Edit one of the instructions it changed, by hand.
      await user.click(screen.getByRole('link', { name: 'Agents' }))
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Agent' }), edited!)
      await user.click(screen.getByRole('button', { name: 'Edit New customers' }))
      const wording = screen.getByRole('textbox', { name: 'Wording for New customers' })
      expect(wording).toHaveFocus()
      await user.clear(wording)
      await user.type(wording, 'Offer a place on the waiting list.')
      await user.click(screen.getByRole('button', { name: `Save New customers for ${edited}` }))
      expect(screen.getByRole('status')).toHaveTextContent(`New customers for ${edited} saved.`)
      expect(screen.getByRole('button', { name: 'Edit New customers' })).toHaveFocus()

      // Undo the batch: the edited instruction stays, the rest go back.
      await user.click(screen.getByRole('link', { name: 'History' }))
      await user.click(await screen.findByRole('button', { name: 'Undo new-customer-wording.csv' }))
      const confirm = screen.getByRole('group', { name: 'Undo new-customer-wording.csv?' })
      expect(confirm).toHaveTextContent('1 instruction will be skipped, because it was changed after this batch:')
      await user.click(within(confirm).getByRole('button', { name: 'Undo 69 changes' }))
      expect(screen.getByText(/It was kept as “Offer a place on the waiting list\.”/)).toBeInTheDocument()

      await user.click(screen.getByRole('link', { name: 'Agents' }))
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Agent' }), edited!)
      expect(screen.getByRole('row', { name: /New customers/ })).toHaveTextContent('Offer a place on the waiting list.')
      await user.selectOptions(screen.getByRole('combobox', { name: 'Agent' }), other!)
      expect(screen.getByRole('row', { name: /New customers/ })).toHaveTextContent('Offer a first visit.')
    },
    SLOW,
  )
})

describe('a row of changes', () => {
  it(
    'keeps its agents on the grid after a click anywhere on it, and lets them go after another',
    async () => {
      const user = userEvent.setup()
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Review december-changes.csv' }))

      const row = document.getElementById('row-5')!
      const pin = within(row).getByRole('button', { name: /^Row 5: show the 115 agents/ })
      expect(pin).toHaveAttribute('aria-pressed', 'false')
      await user.click(within(row).getByText('Autumn discount'))
      expect(pin).toHaveAttribute('aria-pressed', 'true')
      await user.click(within(row).getByText('Autumn discount'))
      expect(pin).toHaveAttribute('aria-pressed', 'false')

      // The agent count is a control inside the row: one click on it is one change, not two.
      await user.click(pin)
      expect(pin).toHaveAttribute('aria-pressed', 'true')

      // The same on the Confirm screen.
      await user.click(screen.getByRole('button', { name: 'Continue' }))
      const confirmPin = screen.getByRole('button', { name: /^Row 5: show the 115 agents/ })
      expect(confirmPin).toHaveAttribute('aria-pressed', 'false')
      await user.click(screen.getByText('Autumn discount'))
      expect(confirmPin).toHaveAttribute('aria-pressed', 'true')
    },
    SLOW,
  )
})

describe('a first visit', () => {
  it(
    'has a glow on the next thing to do, from the first file to Apply, and none after that',
    async () => {
      const user = userEvent.setup()
      const { container } = render(<App />)
      const glowing = () => [...container.querySelectorAll('[data-cue]')]

      // The first file's whole row, which is what a click on it opens.
      const first = screen.getByRole('button', { name: 'Review december-changes.csv' })
      expect(glowing()).toEqual([first.closest('li')])
      await user.click(first)

      // Preview: the link to the rows that will apply, which start out of view.
      const group = screen.getByRole('link', { name: /Will apply/ })
      expect(glowing()).toEqual([group])
      await user.click(group)

      // Then the first addition, update and removal in turn. The glow goes on as soon as the glowing
      // row is pointed at. Pointing at a later one first does not count. Then Continue.
      const moveTo = (line: number, clientY: number) =>
        user.pointer({ target: document.getElementById(`row-${line}`)!, coords: { clientX: 40, clientY } })
      // The link moved the page under the pointer. The row that ends up there is not lit, and does
      // not count, until the pointer itself moves.
      await user.hover(document.getElementById('row-2')!)
      expect(glowing()).toEqual([document.getElementById('row-2')])
      expect(screen.queryAllByText(/get this instruction/)).toHaveLength(0)
      await moveTo(5, 300)
      expect(screen.getAllByText(/lose this instruction/).length).toBeGreaterThan(0)
      for (const [index, line] of [2, 4, 5].entries()) {
        expect(glowing()).toEqual([document.getElementById(`row-${line}`)])
        await moveTo(line, 100 + index * 80)
      }
      expect(screen.getAllByText(/lose this instruction/).length).toBeGreaterThan(0)
      const next = screen.getByRole('button', { name: 'Continue' })
      expect(glowing()).toEqual([next])
      await user.click(next)

      // Confirm: the acknowledgement, then Apply.
      const acknowledge = screen.getByRole('checkbox', { name: /I have checked/ })
      expect(glowing()).toEqual([acknowledge.closest('label')])
      await user.click(acknowledge)
      const apply = screen.getByRole('button', { name: /^Apply to/ })
      expect(glowing()).toEqual([apply])
      await user.click(apply)

      // Once a batch is applied nothing glows again, on this screen or the next file.
      expect(glowing()).toEqual([])
      await user.click(screen.getByRole('button', { name: /Review another file/ }))
      expect(glowing()).toEqual([])
    },
    SLOW,
  )
})
