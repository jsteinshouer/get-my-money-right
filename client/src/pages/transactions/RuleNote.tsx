import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import {
  describeAssignments,
  importApi,
  matchTypeLabel,
  type AssignmentRule,
  type ExistingMatches,
} from '../../api/import'
import { COLUMN_COUNT } from './columns'

type Offer =
  | { step: 'counting' }
  | { step: 'uncounted' }
  | { step: 'counted'; counts: ExistingMatches; applying: boolean; error: string | null }
  | { step: 'applied'; changed: number }
  | { step: 'left' }

/**
 * Said beneath the entry a rule was just written from. The rule is saved, and what that means is
 * said plainly — *future imports*, in those words, since this is the one place a button could be
 * mistaken for acting on what is on screen. Then the count, before anything moves: what matches, and
 * what would change, which differ wherever someone has already filed a match. The offer is the only
 * path by which a rule touches stored transactions (ADR-0002), and it stays until it is answered.
 */
export function RuleNote({
  rule,
  onAnswered,
  onApplied,
}: {
  rule: AssignmentRule
  /** The note has nothing left to ask: it may go when the household moves on. Must be stable. */
  onAnswered: (ruleId: number) => void
  onApplied: () => Promise<void>
}) {
  const [offer, setOffer] = useState<Offer>({ step: 'counting' })

  useEffect(() => {
    let current = true
    void (async () => {
      try {
        const counts = await importApi.countExistingMatches(rule.id)
        if (!current) return
        setOffer({ step: 'counted', counts, applying: false, error: null })
        // An offer of zero is noise: with nothing to change there is nothing to ask.
        if (counts.wouldChange === 0) onAnswered(rule.id)
      } catch {
        if (!current) return
        setOffer({ step: 'uncounted' })
        onAnswered(rule.id)
      }
    })()
    return () => {
      current = false
    }
  }, [rule.id, onAnswered])

  async function apply(counts: ExistingMatches) {
    setOffer({ step: 'counted', counts, applying: true, error: null })
    try {
      const { changed } = await importApi.applyToExisting(rule.id)
      setOffer({ step: 'applied', changed })
      onAnswered(rule.id)
      await onApplied()
    } catch (err) {
      setOffer({
        step: 'counted',
        counts,
        applying: false,
        error:
          err instanceof ApiError && err.status === 409
            ? 'The ledger was busy saving something else, so nothing was changed. Try again.'
            : err instanceof ApiError && err.status === 404
              ? 'That rule has since been deleted, so nothing was changed.'
              : 'Failed to apply the rule, so nothing was changed. Try again.',
      })
    }
  }

  function leave() {
    setOffer({ step: 'left' })
    onAnswered(rule.id)
  }

  const filing = describeAssignments(rule)
  // A rule with tags changes a filed transaction too — it adds the tags, and leaves the filing — so
  // "filed" alone would misreport what it did and what it left.
  const tags = rule.tags.length > 0

  return (
    <tr className="correction">
      <td colSpan={COLUMN_COUNT}>
        <div className="note rule-note" role="status">
          {offer.step === 'left' ? (
            <p>Left as they are. The rule still stands for future imports.</p>
          ) : offer.step === 'applied' ? (
            <p>
              {offer.changed === 0
                ? 'Nothing was left to change: those transactions were filed in the meantime.'
                : tags
                  ? `${countOfTransactions(offer.changed)} brought in line with ${filing}.`
                  : `${countOfTransactions(offer.changed)} filed as ${filing}.`}
            </p>
          ) : (
            <>
              <p>
                Saved. Rows {rule.accountName === null ? '' : `on ${rule.accountName} `}where the description{' '}
                {matchTypeLabel(rule.matchType)} <strong>{rule.matchText}</strong> will be filed as{' '}
                <strong>{filing}</strong> on future imports.
              </p>
              {offer.step === 'uncounted' && (
                <p>The transactions already imported could not be counted, so none of them were changed.</p>
              )}
              {offer.step === 'counted' && offer.counts.matching > 0 && offer.counts.wouldChange === 0 && (
                <p>
                  {offer.counts.matching} match, {offer.counts.matching === 1 ? 'already' : 'all already'}{' '}
                  {tags ? 'filed and tagged' : 'filed'}. Nothing to change.
                </p>
              )}
              {offer.step === 'counted' && offer.counts.wouldChange > 0 && (
                <>
                  <p>
                    {countOfTransactions(offer.counts.matching)} already imported{' '}
                    {offer.counts.matching === 1 ? 'matches' : 'match'} this rule. {whatWouldChange(offer.counts, tags)}
                  </p>
                  <div className="rule-note-actions">
                    <button
                      type="button"
                      aria-busy={offer.applying || undefined}
                      disabled={offer.applying}
                      onClick={() => void apply(offer.counts)}
                    >
                      {offer.counts.wouldChange === 1 ? 'Fix that one' : `Fix those ${offer.counts.wouldChange}`}
                    </button>
                    <button type="button" className="secondary" disabled={offer.applying} onClick={leave}>
                      Leave them
                    </button>
                  </div>
                  {offer.error && (
                    <p className="field-error" role="alert">
                      {offer.error}
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

/** "1 transaction", "12 transactions". */
function countOfTransactions(count: number): string {
  return `${count} ${count === 1 ? 'transaction' : 'transactions'}`
}

/** The difference between the two numbers, and why there is one. */
function whatWouldChange({ matching, wouldChange }: ExistingMatches, tags: boolean): string {
  if (wouldChange === matching) {
    return matching === 1 ? 'It would change.' : `All ${matching} would change.`
  }
  const left = matching - wouldChange
  return `${wouldChange} of them would change; ${left} you have already ${tags ? 'filed and tagged' : 'filed'} ${left === 1 ? 'is' : 'are'} left alone.`
}
