import { useCallback, useMemo, useState } from 'react'
import type { AssignmentRule } from '../../api/import'
import type { Transaction } from '../../api/transactions'

interface Note {
  /** The entry as it was corrected, kept to sit on its line if the list no longer holds it. */
  entry: Transaction
  /** Where the entry sat in the list it was corrected in. */
  at: number
  rule: AssignmentRule
  /** Nothing left to ask: the note may go once the household moves on. */
  answered: boolean
}

/**
 * The note written beneath an entry a rule was just taught from, and the entry it hangs from. Saved
 * from the review queue, the entry leaves the queue as it is filed — so while its note is open it
 * keeps its line, or the note would have nothing to sit beneath and the offer would vanish unanswered.
 */
export function useRuleNote(transactions: Transaction[] | null) {
  const [note, setNote] = useState<Note | null>(null)

  const shown = useMemo(() => {
    if (transactions === null || note === null || transactions.some((t) => t.id === note.entry.id)) {
      return transactions
    }
    const at = Math.min(note.at, transactions.length)
    return [...transactions.slice(0, at), note.entry, ...transactions.slice(at)]
  }, [transactions, note])

  const open = useCallback((entry: Transaction, at: number, rule: AssignmentRule) => {
    setNote({ entry, at, rule, answered: false })
  }, [])

  const markAnswered = useCallback(() => {
    setNote((current) => (current === null ? null : { ...current, answered: true }))
  }, [])

  /** An offer persists until it is answered; an answered note goes when the household moves on. */
  const dismissIfAnswered = useCallback(() => {
    setNote((current) => (current?.answered ? null : current))
  }, [])

  const clear = useCallback(() => setNote(null), [])

  return { note, shown, open, markAnswered, dismissIfAnswered, clear }
}
