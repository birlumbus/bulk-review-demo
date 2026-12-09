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
    expect(parseCsv('"Closed 25, 26 December","line one\nline two","She said ""hi"""\n')).toEqual([
      ['Closed 25, 26 December', 'line one\nline two', 'She said "hi"'],
    ])
  })

  it('reads Windows line endings, a byte-order mark and a last row with no line break', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n3,')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', ''],
    ])
  })
})

describe('readChangeFile', () => {
  it('reads columns in any order and letter case, and treats action and note as optional', () => {
    const result = readChangeFile('x.csv', 'Value,SHOP,Setting\n09:00-17:00,Mill Lane,weekday_hours\n')

    expect(result).toEqual({
      ok: true,
      file: {
        name: 'x.csv',
        rows: [{ line: 2, shop: 'Mill Lane', setting: 'weekday_hours', action: '', value: '09:00-17:00', note: '' }],
      },
    })
  })

  it('numbers rows as a spreadsheet would, counting blank rows it skips', () => {
    const result = readChangeFile('x.csv', 'shop,setting,value\nA,phone,1\n\n,,\nB,phone,2\n')

    expect(result.ok && result.file.rows.map((row) => row.line)).toEqual([2, 5])
  })

  it('trims spaces around values', () => {
    const result = readChangeFile('x.csv', 'shop,setting,value,note\n  Mill Lane , phone ,  01632 960 100 , hello \n')

    expect(result.ok && result.file.rows[0]).toMatchObject({ shop: 'Mill Lane', setting: 'phone', value: '01632 960 100', note: 'hello' })
  })

  it('says which required columns are missing', () => {
    expect(readChangeFile('x.csv', 'shop,hours\nMill Lane,9-5\n')).toEqual({
      ok: false,
      error: 'The first row needs columns called setting and value. It has: shop and hours.',
    })
  })

  it('rejects an empty file and a file with no rows', () => {
    expect(readChangeFile('x.csv', '')).toEqual({ ok: false, error: 'This file is empty.' })
    expect(readChangeFile('x.csv', 'shop,setting,value\n')).toEqual({
      ok: false,
      error: 'This file has column names but no rows under them.',
    })
  })

  it('rejects a file with more rows than the demo reads', () => {
    const text = 'shop,setting,value\n' + 'Mill Lane,phone,01632 960 100\n'.repeat(MAX_ROWS + 1)

    expect(readChangeFile('x.csv', text)).toMatchObject({ ok: false })
  })
})
