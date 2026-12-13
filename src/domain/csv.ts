/** One data row of a change file, as text. `line` is the row number a spreadsheet would show. */
export interface FileRow {
  line: number
  /** add, update or remove. */
  action: string
  /** The name of the instruction the row is about. */
  instruction: string
  /** The wording to save. */
  text: string
  /** When the instruction applies. */
  when: string
  /** For an update: the wording the file expects to find and replace. */
  replaces: string
  /** Who the row is for: all, or regions and agents separated by semicolons. */
  agents: string
  note: string
}

export interface ChangeFile {
  name: string
  rows: FileRow[]
}

export type FileReadResult = { ok: true; file: ChangeFile } | { ok: false; error: string }

export const MAX_ROWS = 200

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

const REQUIRED = ['action', 'instruction', 'agents'] as const

function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * Reads a change file. The first row names the columns, in any order and any
 * letter case: action, instruction and agents are required; text, when,
 * replaces and note are optional.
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
    action: indexOf('action'),
    instruction: indexOf('instruction'),
    text: indexOf('text', 'wording'),
    when: indexOf('when'),
    replaces: indexOf('replaces'),
    agents: indexOf('agents'),
    note: indexOf('note', 'notes'),
  }
  const cell = (record: string[], index: number) => (index === -1 ? '' : (record[index] ?? '').trim())

  const rows: FileRow[] = []
  records.slice(1).forEach((record, index) => {
    if (record.every((field) => field.trim() === '')) return
    rows.push({
      line: index + 2, // Row 1 is the header.
      action: cell(record, at.action),
      instruction: cell(record, at.instruction),
      text: cell(record, at.text),
      when: cell(record, at.when),
      replaces: cell(record, at.replaces),
      agents: cell(record, at.agents),
      note: cell(record, at.note),
    })
  })

  if (rows.length === 0) return { ok: false, error: 'This file has column names but no rows under them.' }
  if (rows.length > MAX_ROWS) {
    return { ok: false, error: `This file has ${rows.length} rows. The demo reads up to ${MAX_ROWS}.` }
  }

  return { ok: true, file: { name, rows } }
}
