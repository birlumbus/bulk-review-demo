/** One data row of a change file, as text. `line` is the row number a spreadsheet would show. */
export interface FileRow {
  line: number
  shop: string
  setting: string
  action: string
  value: string
  note: string
}

export interface ChangeFile {
  name: string
  rows: FileRow[]
}

export type FileReadResult = { ok: true; file: ChangeFile } | { ok: false; error: string }

export const MAX_ROWS = 500

/**
 * Splits CSV text into records of fields. Handles quoted fields, doubled quotes
 * inside them, commas and line breaks inside quotes, CRLF line endings and a
 * leading byte-order mark.
 */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^﻿/, '')
  const records: string[][] = []
  let record: string[] = []
  let field = ''
  let inQuotes = false

  const endField = () => {
    record.push(field)
    field = ''
  }
  const endRecord = () => {
    endField()
    records.push(record)
    record = []
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
    } else if (char === '"' && field === '') {
      inQuotes = true
    } else if (char === ',') {
      endField()
    } else if (char === '\n') {
      endRecord()
    } else if (char === '\r') {
      if (input[i + 1] === '\n') i++
      endRecord()
    } else {
      field += char
    }
  }

  // A final record with no line break after it.
  if (field !== '' || record.length > 0) endRecord()
  return records
}

const REQUIRED = ['shop', 'setting', 'value'] as const

function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * Reads a change file. The first row names the columns, in any order and any
 * letter case: shop, setting and value are required, action and note are optional.
 */
export function readChangeFile(name: string, text: string): FileReadResult {
  const records = parseCsv(text)
  const header = records[0]
  if (!header || header.every((cell) => cell.trim() === '')) {
    return { ok: false, error: 'This file is empty.' }
  }

  const columns = header.map((cell) => cell.trim().toLowerCase())
  const indexOf = (...names: string[]) => columns.findIndex((column) => names.includes(column))

  const missing = REQUIRED.filter((column) => indexOf(column) === -1)
  if (missing.length > 0) {
    const noun = missing.length === 1 ? 'a column' : 'columns'
    return {
      ok: false,
      error: `The first row needs ${noun} called ${listOf(missing)}. It has: ${listOf(columns.filter(Boolean)) || 'nothing'}.`,
    }
  }

  const at = {
    shop: indexOf('shop'),
    setting: indexOf('setting'),
    value: indexOf('value'),
    action: indexOf('action'),
    note: indexOf('note', 'notes'),
  }
  const cell = (record: string[], index: number) => (index === -1 ? '' : (record[index] ?? '').trim())

  const rows: FileRow[] = []
  records.slice(1).forEach((record, index) => {
    if (record.every((field) => field.trim() === '')) return
    rows.push({
      line: index + 2, // Row 1 is the header.
      shop: cell(record, at.shop),
      setting: cell(record, at.setting),
      action: cell(record, at.action),
      value: cell(record, at.value),
      note: cell(record, at.note),
    })
  })

  if (rows.length === 0) return { ok: false, error: 'This file has column names but no rows under them.' }
  if (rows.length > MAX_ROWS) {
    return { ok: false, error: `This file has ${rows.length} rows. The demo reads up to ${MAX_ROWS}.` }
  }

  return { ok: true, file: { name, rows } }
}
