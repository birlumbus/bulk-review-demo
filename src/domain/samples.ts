/**
 * Sample change files. Everything here is made up: the shops, the hours and
 * the phone numbers (01632 960 is a range set aside for fiction).
 */

export interface SampleFile {
  name: string
  preparedBy: string
  summary: string
  text: string
}

const winterHours = `shop,setting,action,value,note
Harbour Street,weekday_hours,set,09:00-17:00,Winter hours start on 14 December
Harbour Street,sunday_hours,set,closed,Sunday footfall is too low in winter
Mill Lane,weekday_hours,set,09:00-17:00,Winter hours start on 14 December
Mill Road,weekday_hours,set,9:00-18:00,Staying on current hours
Mill,saturday_hours,set,10:00-16:00,The rota only says "Mill"
Old Quay,weekday_hours,set,09:00-17:00,Winter hours start on 14 December
Old Quay,notice,delete,,Thursday late opening ends for the winter
Station Yard,weekday_hours,set,08:00-17:30,Keeps the early start for commuters
Station Yard,sunday_hours,set,,Could not find Sunday hours in the winter rota
Northgate,weekday_hours,set,10:00-16:00,From the winter rota
Northgate,weekday_hours,set,09:30-16:30,From the manager's email
Castle Hill,saturday_hours,set,9:00-25:00,Copied from the rota as written
Riverside Arcade,weekday_hours,set,10:00-16:00,Winter hours start on 14 December
Harbor Steet,weekday_hours,set,09:00-17:00,
Castle Hill,parking,set,Behind the shop,
Castle Hill,sunday_hours,set,closed,
Mill Lane,notice,set,Closed on 25 and 26 December,
Mill Road,notice,set,Closed on 25 and 26 December,
Castle Hill,repair_days,set,5,Fewer mechanics over the holidays
`

const contactDetails = `shop,setting,action,value
Harbour Street,phone,set,01632 960 201
Mill Lane,phone,set,01632 960 202
Mill Road,phone,set,01632 960 203
Old Quay,phone,set,01632 960 204
Station Yard,phone,set,01632960105
Northgate,booking,set,on
Castle Hill,booking,set,on
`

const holidayClosures = `Shop,Setting,Value,Action,Notes
"Harbour Street",Shop notice,"Closed on 25, 26 December and 1 January",set,
Mill Lane,notice,"Closed on 25, 26 December and 1 January",,
mill road,Notice,"Closed on 25, 26 December and 1 January",SET,
Old Quay,notice,"Closed on 25, 26 December and 1 January",replace,
Station Yard,notice,,set,Ask the manager what to say
Northgate,repair turnaround,three,set,
Riverside,sunday hours,closed,set,
Quayside,notice,"Closed on 25, 26 December and 1 January",set,
Castle Hill,sunday hours,,delete,Sunday opening is under review
Riverside Arcade,notice,,delete,
Northgate,notice,,delete,
Mill Lane,online booking,yes,set,
Castle Hill,opening hours,10:00-16:00,set,
`

export const SAMPLES: readonly SampleFile[] = [
  {
    name: 'winter-hours.csv',
    preparedBy: 'Prepared by an AI agent from the winter rota',
    summary: 'A typical batch. Most rows apply, five need an answer and two can’t be used.',
    text: winterHours,
  },
  {
    name: 'contact-details.csv',
    preparedBy: 'Exported by a script',
    summary: 'A clean batch. Every row applies except one that is already up to date.',
    text: contactDetails,
  },
  {
    name: 'holiday-closures.csv',
    preparedBy: 'Typed by hand in a spreadsheet',
    summary: 'A messy batch, with quoted commas, mixed letter case, deletes and several mistakes.',
    text: holidayClosures,
  },
]
