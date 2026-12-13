/** A run of words that both wordings share, or that only the old or the new one has. */
export interface DiffPart {
  kind: 'same' | 'removed' | 'added'
  text: string
}

/**
 * Compares two wordings word by word, so a reworded instruction can be shown
 * once with only the changed words struck through and replaced. Uses the
 * longest run of words the two have in common, in order.
 */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.split(' ').filter(Boolean)
  const b = after.split(' ').filter(Boolean)

  // common[i][j] is the length of the longest common run of words in a[i..] and b[j..].
  const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }

  const parts: DiffPart[] = []
  const push = (kind: DiffPart['kind'], word: string) => {
    const last = parts[parts.length - 1]
    if (last?.kind === kind) last.text += ` ${word}`
    else parts.push({ kind, text: word })
  }

  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i]!)
      i++
      j++
    } else if (common[i + 1]![j]! >= common[i]![j + 1]!) {
      push('removed', a[i++]!)
    } else {
      push('added', b[j++]!)
    }
  }
  while (i < a.length) push('removed', a[i++]!)
  while (j < b.length) push('added', b[j++]!)

  // Show what was removed before what replaced it.
  for (let k = 0; k < parts.length - 1; k++) {
    if (parts[k]!.kind === 'added' && parts[k + 1]!.kind === 'removed') {
      ;[parts[k], parts[k + 1]] = [parts[k + 1]!, parts[k]!]
    }
  }
  return parts
}
