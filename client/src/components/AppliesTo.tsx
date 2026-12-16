import type { Account } from '../api/accounts'
import { matchTypes, type IgnoreMatchType } from '../api/import'
import { AccountSelect } from './AccountSelect'

/** How far an answer to "what is this?" reaches. */
export type Reach = 'one' | 'rule' | 'skip'

/** Which rows a rule written from the slip holds itself up against. `''` is every account. */
export interface MatchDraft {
  matchType: IgnoreMatchType
  matchText: string
  accountId: number | ''
}

/**
 * The second half of a correction slip: the same answer, reaching one entry, every row like it, or
 * — instead — striking rows like it out of the import. One wording and one order wherever a slip
 * offers it, so "import rule, two kinds" is the thing a household member touches rather than a
 * data model. The match fields belong to both rule branches; with neither chosen they stay on
 * screen, disabled, so the slip never resizes under the cursor.
 */
export function AppliesTo({
  id,
  reach,
  onReachChange,
  offerOne,
  oneLabel = 'This row only',
  offerSkip,
  match,
  onMatchChange,
  accounts,
  matchError,
}: {
  /** A prefix for the fields' ids, unique on the page. */
  id: string
  reach: Reach
  onReachChange: (reach: Reach) => void
  /** False where there is no one-off to make — a row that is not going in. */
  offerOne: boolean
  /** What the one-off is called where it is offered: a row in an import, a transaction in the ledger. */
  oneLabel?: string
  /** False where skipping means nothing — a transaction already in the ledger (ticket 16). */
  offerSkip: boolean
  match: MatchDraft
  onMatchChange: (match: MatchDraft) => void
  accounts: Account[]
  /** A refusal that belongs to the words — said under them, with the field marked. */
  matchError: string | null
}) {
  const matching = reach !== 'one'

  return (
    <fieldset className="applies-to">
      <legend className="rule-lead">Applies to</legend>

      {offerOne && (
        <label className="applies-choice" htmlFor={`${id}-one`}>
          <input
            id={`${id}-one`}
            type="radio"
            name={`${id}-reach`}
            checked={reach === 'one'}
            onChange={() => onReachChange('one')}
          />
          {oneLabel}
        </label>
      )}

      <label className="applies-choice" htmlFor={`${id}-rule`}>
        <input
          id={`${id}-rule`}
          type="radio"
          name={`${id}-reach`}
          checked={reach === 'rule'}
          onChange={() => onReachChange('rule')}
        />
        Every row where the description
      </label>

      <fieldset className="rule-fields applies-match" disabled={!matching}>
        <legend className="visually-hidden">Rows like this</legend>
        <label htmlFor={`${id}-type`}>
          Match
          <select
            id={`${id}-type`}
            value={match.matchType}
            onChange={(event) => onMatchChange({ ...match, matchType: event.target.value as IgnoreMatchType })}
          >
            {matchTypes.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label htmlFor={`${id}-text`}>
          These words
          <input
            id={`${id}-text`}
            value={match.matchText}
            onChange={(event) => onMatchChange({ ...match, matchText: event.target.value })}
            aria-invalid={matchError !== null}
            aria-describedby={matchError ? `${id}-text-error` : undefined}
            maxLength={200}
          />
          {matchError && (
            <small id={`${id}-text-error`} className="field-error" role="alert">
              {matchError}
            </small>
          )}
        </label>

        <label htmlFor={`${id}-scope`}>
          For
          <AccountSelect
            id={`${id}-scope`}
            accounts={accounts}
            value={match.accountId}
            onChange={(accountId) => onMatchChange({ ...match, accountId })}
            includeAllOption
          />
        </label>
      </fieldset>

      {offerSkip && (
        <label className="applies-choice" htmlFor={`${id}-skip`}>
          <input
            id={`${id}-skip`}
            type="radio"
            name={`${id}-reach`}
            checked={reach === 'skip'}
            onChange={() => onReachChange('skip')}
          />
          Skip rows like this instead
        </label>
      )}
    </fieldset>
  )
}
