import { EVERY_REPLY } from './types'

/**
 * Checks for the three things a person or a file can give for an instruction:
 * its name, its wording, and when it applies. Each check returns the text in
 * the one form that is saved, so values written in different ways compare as equal.
 */

export const NAME_MAX = 60
export const TEXT_MAX = 400
export const WHEN_MAX = 120

export const TEXT_HINT = `One or two sentences, up to ${TEXT_MAX} characters`
export const WHEN_HINT = 'Every reply, or a condition such as: When a price is asked for'

/** Lower-case, and treat spaces, hyphens and underscores as the same thing. */
export function looseKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
}

/** The key an instruction is saved under. */
export function instructionKey(name: string): string {
  return looseKey(name)
}

export type Checked = { ok: true; value: string } | { ok: false; message: string }

const bad = (message: string): Checked => ({ ok: false, message })
const good = (value: string): Checked => ({ ok: true, value })

/**
 * One space between words, none at the ends, and one kind of apostrophe, so
 * wording typed with a straight apostrophe equals the same wording saved with a curly one.
 */
export function tidy(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(\p{L})'(\p{L})/gu, '$1’$2')
    .replace(/(\p{L})'(?=\s|$|[.,;:!?])/gu, '$1’')
}

export function checkName(raw: string): Checked {
  const name = tidy(raw)
  if (name === '') return bad('An instruction needs a name.')
  if (name.length > NAME_MAX) return bad(`A name can be up to ${NAME_MAX} characters. This one is ${name.length}.`)
  return good(name)
}

export function checkText(raw: string): Checked {
  const text = tidy(raw)
  if (text === '') return bad('The wording is needed.')
  if (text.length > TEXT_MAX) return bad(`The wording can be up to ${TEXT_MAX} characters. This is ${text.length}.`)
  return good(text)
}

const EVERY_REPLY_WORDS = ['every reply', 'every message', 'always', 'all replies']

export function checkWhen(raw: string): Checked {
  const when = tidy(raw)
  if (when === '') return bad('Say when the instruction applies.')
  if (EVERY_REPLY_WORDS.includes(looseKey(when))) return good(EVERY_REPLY)
  if (when.length > WHEN_MAX) return bad(`This can be up to ${WHEN_MAX} characters. It is ${when.length}.`)
  return good(when)
}

export function isEveryReply(when: string): boolean {
  return when === EVERY_REPLY
}
