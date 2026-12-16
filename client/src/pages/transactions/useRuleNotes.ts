import { useCallback, useMemo, useState } from 'react'
import type { AssignmentRule } from '../../api/import'
import type { Transaction } from '../../api/transactions'

export interface Note {
  /** The entry as it was corrected, kept to sit on its line if the list no longer holds it. */
  entry: Transaction
  /** Where the entry sat in the list it was corrected in. */
  at: number
  rule: AssignmentRule
  /** Nothing left to ask: the note may go once the household moves on. */
  answered: boolean
}

/**
 * The notes written beneath entries a rule was just taught from, and the entries they hang from.
 * An offer is the only way its rule ever reaches the ledger (ADR-0002), so an unanswered one is
 * never dropped — not by a filter change, not by the next rule taught. Saved from the review queue,
 * an entry leaves the queue as it is filed, so while its note is open it keeps its line, or the note
 * would have nothing to sit beneath. Answered notes go when the household moves on.
 */
export function useRuleNotes(transactions: Transaction[] | null) {
  const [notes, setNotes] = useState<Note[]>([])

  const shown = useMemo(() => {
    if (transactions === null) return null
    const list = [...transactions]
    for (const note of [...notes].sort((a, b) => a.at - b.at)) {
      if (!list.some((t) => t.id === note.entry.id)) {
        list.splice(Math.min(note.at, list.length), 0, note.entry)
      }
    }
    return list
  }, [transactions, notes])

  const open = useCallback((entry: Transaction, at: number, rule: AssignmentRule) => {
    setNotes((current) => [...current.filter((n) => !n.answered), { entry, at, rule, answered: false }])
  }, [])

  const markAnswered = useCallback((ruleId: number) => {
    setNotes((current) => current.map((n) => (n.rule.id === ruleId ? { ...n, answered: true } : n)))
  }, [])

  const dismissAnswered = useCallback(() => {
    setNotes((current) => (current.some((n) => n.answered) ? current.filter((n) => !n.answered) : current))
  }, [])

  const notesFor = (entryId: number) => notes.filter((n) => n.entry.id === entryId)

  return { shown, notesFor, open, markAnswered, dismissAnswered }
}
