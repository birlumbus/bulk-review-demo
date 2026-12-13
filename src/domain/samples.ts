/**
 * Sample change files. Everything here is made up: the instructions and the
 * phone number (0808 157 0 is a range set aside for fiction). Regions and
 * branches have the placeholder names seed.ts gives them.
 *
 * Each file is written to show particular rules against the starting data in
 * seed.ts. samples.test.ts pins what each one does.
 */

export interface SampleFile {
  name: string
  preparedBy: string
  text: string
}

// Rows that need input: 3 (some branches have their own wording), 6 (a branch
// number with a digit missing) and 10 (no wording). Problems: 9 (a misspelt
// instruction) and 11 (no such region). Row 8 changes nothing. Row 4 is the one
// that moves the grid: it makes an instruction apply on every reply in the two
// busiest regions.
const DECEMBER_CHANGES = `action,instruction,text,when,replaces,agents,note
add,Price list,Send the price list.,When a price is asked for,,all,On trial in Region 2
update,Refunds,Never promise a refund or a replacement.,,Never promise a refund.,all,
update,Cancellations,,Every reply,,Region 3; Region 5,Say it up front
remove,Autumn discount,,,,all,The offer has ended
add,Out-of-hours line,Give the out-of-hours line: 0808 157 0142.,Outside opening hours,,Branch 16,
update,Parking,Say parking is free for two hours.,,Say parking is free.,Branch 101; Branch 104; Branch 111; Branch 112,New car park operator
add,Contact number,Ask for a contact number.,When a booking is made,,all,
update,Remindrs,Say a reminder is sent a week before.,,,all,
add,Vouchers,,When a voucher is mentioned,,Region 4,Wording to follow
update,Tone,Be friendly.,,,Region 7,
`

// A batch with nothing to answer and nothing flagged.
const NEW_CUSTOMER_WORDING = `action,instruction,text,when,replaces,agents
update,New customers,Offer a first visit within two weeks.,,Offer a first visit.,Region 2
update,Visit length,Say a first visit takes 30 minutes.,,Say a first visit takes 20 minutes.,Region 2
add,Student discount,Offer 10% off with a student card.,When asked about student discount,,Branch 201; Branch 203; Branch 206
`

// Rows 3 and 4 give Region 3 two different reminder wordings. Row 5 repeats row 2 for one region.
const CHRISTMAS_CLOSURE = `action,instruction,text,when,replaces,agents,note
add,Christmas closure,Say the branch is closed 24 December to 1 January.,When asked about Christmas,,all,
update,Reminders,Say a reminder is sent two working days before.,,,Region 3,
update,Reminders,Say a reminder is sent the day before.,,,Region 3,From the regional manager
add,Christmas closure,Say the branch is closed 24 December to 1 January.,When asked about Christmas,,Region 6,
remove,Student discount,,,,Region 1,
`

export const SAMPLES: readonly SampleFile[] = [
  { name: 'december-changes.csv', preparedBy: 'Prepared by an AI assistant', text: DECEMBER_CHANGES },
  { name: 'new-customer-wording.csv', preparedBy: 'Exported from a spreadsheet', text: NEW_CUSTOMER_WORDING },
  { name: 'christmas-closure.csv', preparedBy: 'Prepared by an AI assistant', text: CHRISTMAS_CLOSURE },
]
