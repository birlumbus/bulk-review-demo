import { describe, expect, it } from 'vitest'
import { diffWords } from './diff'
import { checkName, checkText, checkWhen, instructionKey, tidy } from './instructions'
import { makeAgent } from './testing'
import { EVERY_REPLY, loadOf, totalOf, writeRevisions } from './types'

describe('checking what a file or a person gives', () => {
  it('saves an instruction under one key however its name is spaced or cased', () => {
    expect(instructionKey('Price range')).toBe('price range')
    expect(instructionKey('  price-range ')).toBe('price range')
    expect(instructionKey('PRICE_RANGE')).toBe('price range')
  })

  it('tidies spacing and uses one kind of apostrophe', () => {
    expect(tidy("  Don't   promise  the customers' results. ")).toBe('Don’t promise the customers’ results.')
  })

  it('needs a name, wording and a "when", and limits their length', () => {
    expect(checkName('  ')).toEqual({ ok: false, message: 'An instruction needs a name.' })
    expect(checkName('x'.repeat(61))).toEqual({ ok: false, message: 'A name can be up to 60 characters. This one is 61.' })
    expect(checkText('')).toEqual({ ok: false, message: 'The wording is needed.' })
    expect(checkText('x'.repeat(400))).toEqual({ ok: true, value: 'x'.repeat(400) })
    expect(checkWhen('')).toEqual({ ok: false, message: 'Say when the instruction applies.' })
    expect(checkWhen('x'.repeat(121))).toEqual({ ok: false, message: 'This can be up to 120 characters. It is 121.' })
  })

  it('reads "always" and "every message" as every reply, and keeps any other condition as written', () => {
    expect(checkWhen('always')).toEqual({ ok: true, value: EVERY_REPLY })
    expect(checkWhen('EVERY  message')).toEqual({ ok: true, value: EVERY_REPLY })
    expect(checkWhen('When a price is asked for')).toEqual({ ok: true, value: 'When a price is asked for' })
  })
})

describe('an agent’s instructions', () => {
  const agent = makeAgent('Branch 101', 'Region 1', {
    Tone: 'Write plainly.',
    Emoji: 'Don’t use emoji.',
    Parking: ['Say parking is free.', 'When asked how to get there'],
  })

  it('counts the instructions that apply on every reply apart from the total', () => {
    expect(loadOf(agent)).toBe(2)
    expect(totalOf(agent)).toBe(3)
  })

  it('does not count a removed instruction', () => {
    const [removed] = writeRevisions([agent], [{ agentId: 'branch-101', key: 'emoji', revision: { name: 'Emoji', value: null, source: { kind: 'hand' }, at: 1 } }])

    expect(loadOf(removed!)).toBe(1)
    expect(totalOf(removed!)).toBe(2)
    expect(loadOf(agent)).toBe(2)
  })
})

describe('diffWords', () => {
  it('marks only the words that changed, removed before added', () => {
    expect(diffWords('Never promise a refund. Suggest a call instead.', 'Never give money back or credit. Suggest a call instead.')).toEqual([
      { kind: 'same', text: 'Never' },
      { kind: 'removed', text: 'promise a refund.' },
      { kind: 'added', text: 'give money back or credit.' },
      { kind: 'same', text: 'Suggest a call instead.' },
    ])
  })

  it('handles words added or removed at the end, and wording that is the same', () => {
    expect(diffWords('Say parking is free.', 'Say parking is free. Mention the side entrance.')).toEqual([
      { kind: 'same', text: 'Say parking is free.' },
      { kind: 'added', text: 'Mention the side entrance.' },
    ])
    expect(diffWords('Say parking is free for customers.', 'Say parking is free')).toEqual([
      { kind: 'same', text: 'Say parking is free' },
      { kind: 'removed', text: 'for customers.' },
    ])
    expect(diffWords('Ask one question.', 'Ask one question.')).toEqual([{ kind: 'same', text: 'Ask one question.' }])
  })

  it('replaces the whole wording when nothing is shared', () => {
    expect(diffWords('Be brief.', 'Use full sentences.')).toEqual([
      { kind: 'removed', text: 'Be brief.' },
      { kind: 'added', text: 'Use full sentences.' },
    ])
  })
})
