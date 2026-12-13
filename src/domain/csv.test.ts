import { describe, expect, it } from 'vitest'
import { MAX_ROWS, parseCsv, readChangeFile } from './csv'

describe('parseCsv', () => {
  it('splits plain rows and fields', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ])
  })

  it('keeps commas, line breaks and doubled quotes inside quoted fields', () => {
    expect(parseCsv('text\n"Write in a warm, plain tone."\n"two\nlines"\n"say ""hello"""\n')).toEqual([
      ['text'],
      ['Write in a warm, plain tone.'],
      ['two\nlines'],
      ['say "hello"'],
    ])
  })

  it('reads Windows line endings, a byte-order mark and a last row with no line break', () => {
    expect(parseCsv('﻿action,agents\r\nadd,all\r\nremove,Region 1')).toEqual([
      ['action', 'agents'],
      ['add', 'all'],
      ['remove', 'Region 1'],
    ])
  })
})

describe('readChangeFile', () => {
  it('reads columns in any order and letter case, and treats text, when, replaces and note as optional', () => {
    const result = readChangeFile('a.csv', 'Agents,INSTRUCTION,Action\nRegion 1,Parking,remove\n')

    expect(result).toEqual({
      ok: true,
      file: {
        name: 'a.csv',
        rows: [{ line: 2, action: 'remove', instruction: 'Parking', text: '', when: '', replaces: '', agents: 'Region 1', note: '' }],
      },
    })
  })

  it('reads every column when they are all there', () => {
    const result = readChangeFile(
      'a.csv',
      'action,instruction,text,when,replaces,agents,note\nupdate,Parking,"Free for two hours, then paid.",Every reply,Free for customers.,Region 1; Region 2,New operator\n',
    )

    expect(result.ok && result.file.rows[0]).toEqual({
      line: 2,
      action: 'update',
      instruction: 'Parking',
      text: 'Free for two hours, then paid.',
      when: 'Every reply',
      replaces: 'Free for customers.',
      agents: 'Region 1; Region 2',
      note: 'New operator',
    })
  })

  it('numbers rows as a spreadsheet would, counting blank rows it skips', () => {
    const result = readChangeFile('a.csv', 'action,instruction,agents\nremove,Parking,Region 1\n\n,,\nremove,Emoji,Region 2\n')

    expect(result.ok && result.file.rows.map((row) => row.line)).toEqual([2, 5])
  })

  it('trims spaces around values', () => {
    const result = readChangeFile('a.csv', ' action , instruction , agents \n  remove ,  Parking  , Region 1 \n')

    expect(result.ok && result.file.rows[0]).toMatchObject({ action: 'remove', instruction: 'Parking', agents: 'Region 1' })
  })

  it('says which required columns are missing', () => {
    expect(readChangeFile('a.csv', 'instruction,text\nParking,Free\n')).toEqual({
      ok: false,
      error: 'The first row needs columns called action and agents. It has: instruction and text.',
    })
    expect(readChangeFile('a.csv', 'action,instruction\nremove,Parking\n')).toEqual({
      ok: false,
      error: 'The first row needs a column called agents. It has: action and instruction.',
    })
  })

  it('rejects an empty file and a file with no rows', () => {
    expect(readChangeFile('a.csv', '')).toEqual({ ok: false, error: 'This file is empty.' })
    expect(readChangeFile('a.csv', 'action,instruction,agents\n')).toEqual({
      ok: false,
      error: 'This file has column names but no rows under them.',
    })
  })

  it('rejects a file with more rows than the demo reads', () => {
    const rows = Array.from({ length: MAX_ROWS + 1 }, () => 'remove,Parking,Region 1').join('\n')

    expect(readChangeFile('a.csv', `action,instruction,agents\n${rows}\n`)).toEqual({
      ok: false,
      error: `This file has ${MAX_ROWS + 1} rows. The demo reads up to ${MAX_ROWS}.`,
    })
  })
})
