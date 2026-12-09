// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

beforeEach(() => {
  window.location.hash = ''
  // jsdom has no layout, so it leaves scrolling unimplemented.
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(cleanup)

const groupCount = (label: string) =>
  within(screen.getByRole('navigation', { name: 'Row groups' })).getByRole('link', { name: new RegExp(label) })

describe('reviewing a batch', () => {
  it('goes from a sample file to an applied batch, with answers, an exclusion and flagged changes', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Review winter-hours.csv' }))

    // Preview: focus moves to the new heading, and every row is in one of four groups.
    expect(screen.getByRole('heading', { name: 'Preview what the file would do' })).toHaveFocus()
    expect(groupCount('Problems')).toHaveTextContent('2')
    expect(groupCount('Needs input')).toHaveTextContent('5')
    expect(groupCount('Will apply')).toHaveTextContent('10')
    expect(groupCount('No change')).toHaveTextContent('2')

    // A missing value: an invalid answer is refused with a reason, a valid one is accepted.
    const sunday = screen.getByRole('textbox', { name: 'Sunday hours for Station Yard' })
    await user.type(sunday, 'lunchtime{Enter}')
    expect(sunday).toBeInvalid()
    expect(screen.getByRole('alert')).toHaveTextContent('Hours need an opening and a closing time')
    expect(sunday).toHaveFocus()
    await user.clear(sunday)
    await user.type(sunday, '11-15{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('Row 10 will now apply.')
    expect(screen.getByRole('heading', { name: /Needs input/ })).toHaveFocus()

    // An ambiguous shop, a conflict between two rows, and a row the person leaves out.
    await user.click(screen.getByRole('radio', { name: 'Mill Road' }))
    await user.click(screen.getByRole('button', { name: 'Use this shop for row 6' }))
    await user.click(screen.getByRole('button', { name: 'Use row 11 and exclude row 12' }))
    expect(screen.getByRole('status')).toHaveTextContent('Row 11 will be used. Row 12 is excluded.')
    await user.click(screen.getByRole('button', { name: 'Exclude row 9' }))
    expect(screen.getByRole('button', { name: 'Include row 9 again' })).toHaveFocus()

    expect(groupCount('Needs input')).toHaveTextContent('1')
    expect(groupCount('Will apply')).toHaveTextContent('12')
    expect(screen.getByText(/1 row still needs input and will be left out/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue' }))

    // Confirmation: one table row per change, flagged rows first, old values struck through.
    const table = screen.getByRole('table', { name: /Changes to apply/ })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(1 + 12)
    expect(rows[1]).toHaveTextContent('Harbour Street')
    expect(rows[1]).toHaveTextContent('Closes a day')
    expect(within(rows[1]!).getByText('10:00–16:00').closest('del')).not.toBeNull()
    expect(within(rows[1]!).getByText('Closed').closest('ins')).not.toBeNull()
    expect(within(table).getAllByText(/Deletes a value|Shop is switched off|Closes a day/)).toHaveLength(3)

    // Flagged changes have to be acknowledged before the batch can be applied.
    await user.click(screen.getByRole('button', { name: 'Apply 12 changes' }))
    const acknowledge = screen.getByRole('checkbox', { name: 'I have checked the 3 flagged changes' })
    expect(acknowledge).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Tick this box')
    await user.keyboard(' ')
    await user.click(screen.getByRole('button', { name: 'Apply 12 changes' }))

    // Result.
    expect(screen.getByRole('heading', { name: 'Batch applied' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('12 changes applied from winter-hours.csv.')
    expect(screen.getByText(/7 rows: 2 problems, 1 without an answer, 2 excluded by you and 2 with no change/)).toBeInTheDocument()
  })

  it('reports a file it cannot read, and opens one it can', async () => {
    const user = userEvent.setup()
    render(<App />)
    const upload = screen.getByLabelText('Choose a CSV file')

    await user.upload(upload, new File(['shop,hours\nMill Lane,9-5\n'], 'bad.csv', { type: 'text/csv' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'bad.csv could not be read. The first row needs columns called setting and value.',
    )

    await user.upload(
      upload,
      new File(['shop,setting,value\nMill Lane,weekday_hours,10:00-16:00\n'], 'mine.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByRole('heading', { name: 'Preview what the file would do' })).toBeInTheDocument()
    expect(groupCount('Will apply')).toHaveTextContent('1')
  })
})

describe('undoing a batch', () => {
  it('skips a value that was edited by hand after the batch, and says which and why', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('link', { name: 'Recent changes' }))
    await user.click(await screen.findByRole('button', { name: 'Undo repair-turnaround.csv' }))

    // The confirmation says what will happen before anything changes.
    const confirm = screen.getByRole('group', { name: 'Undo repair-turnaround.csv?' })
    expect(confirm).toHaveFocus()
    expect(confirm).toHaveTextContent('3 values will go back to what they were before this batch.')
    expect(confirm).toHaveTextContent('1 value will be skipped')
    expect(confirm).toHaveTextContent(/Old Quay, repair turnaround: edited by hand on .+\. It stays at 5 days\./)

    await user.click(within(confirm).getByRole('button', { name: 'Undo 3 changes' }))

    expect(screen.getByRole('status')).toHaveTextContent(
      'repair-turnaround.csv undone. 3 values put back, 1 skipped because of later edits.',
    )
    expect(screen.getByText(/It was kept at 5 days\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo repair-turnaround.csv' })).not.toBeInTheDocument()
  })

  it('does not offer undo for a batch older than 30 days', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('link', { name: 'Recent changes' }))

    expect(await screen.findByText(/Undo ended on/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo autumn-hours.csv' })).not.toBeInTheDocument()
  })

  it('keeps a later edit made in Shop settings when a new batch is undone', async () => {
    const user = userEvent.setup()
    render(<App />)

    // Apply a clean batch.
    await user.click(screen.getByRole('button', { name: 'Review contact-details.csv' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Apply 6 changes' }))
    await user.click(screen.getByRole('button', { name: 'See recent changes' }))

    // Edit one of its values by hand. The link opens that value ready to edit.
    await user.click(screen.getByRole('button', { name: 'Show changes in contact-details.csv' }))
    await user.click(screen.getByRole('button', { name: 'Edit phone number for Mill Lane by hand' }))
    const phone = await screen.findByRole('textbox', { name: 'Phone for Mill Lane' })
    expect(phone).toHaveFocus()
    await user.clear(phone)
    await user.type(phone, '01632 960 299{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('Phone for Mill Lane saved as 01632 960 299.')
    expect(screen.getByRole('button', { name: 'Edit phone number for Mill Lane' })).toHaveFocus()

    // Undo the batch: five values go back, the edited one stays.
    await user.click(screen.getByRole('link', { name: 'Recent changes' }))
    await user.click(await screen.findByRole('button', { name: 'Undo contact-details.csv' }))
    await user.click(screen.getByRole('button', { name: 'Undo 5 changes' }))
    expect(screen.getByText(/It was kept at 01632 960 299\./)).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Shop settings' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Shop' }), 'Mill Lane')
    expect(screen.getByRole('row', { name: /Phone/ })).toHaveTextContent('01632 960 299')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Shop' }), 'Harbour Street')
    expect(screen.getByRole('row', { name: /Phone/ })).toHaveTextContent('01632 960 101')
  })
})
