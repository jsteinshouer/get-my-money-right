import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Account } from '../../api/accounts'
import type { Category } from '../../api/categories'
import { ApiError } from '../../api/client'
import { importApi, type AssignmentRule, type IgnoreRule, type PreviewRow } from '../../api/import'
import type { Tag } from '../../api/tags'
import type { NeedWant } from '../../api/transactions'
import { AppliesTo, type MatchDraft, type Reach } from '../../components/AppliesTo'
import { CategoryCombobox } from '../../components/CategoryCombobox'
import { NeedWantSelect } from '../../components/NeedWantSelect'
import { TagLine } from '../../components/TagLine'
import { correctionFrom, filingOf, goingIn, type Correction } from './corrections'

export type SlipSaved =
  | { reach: 'one'; correction: Correction | null }
  | { reach: 'rule'; rule: AssignmentRule }
  | { reach: 'skip'; rule: IgnoreRule }

const ALREADY_WRITTEN = 'That rule is already written — same words, same kind of match, same accounts.'

/**
 * At the row, one question — what is this? — and the rule is just how far the answer reaches. The
 * `CorrectionSlip` idiom: the entry stays on its line and the answer is written on a slip beneath
 * it, as a real form. *This row only* is a one-off on the pending import; *every row where…* writes
 * an assignment rule; *skip rows like this* writes an ignore rule, exactly as #9 did.
 */
export function RowSlip({
  row,
  correction,
  accounts,
  accountId,
  categories,
  tags,
  onCreateCategory,
  onCreateTag,
  onSaved,
  onCancel,
}: {
  row: PreviewRow
  correction: Correction | undefined
  accounts: Account[]
  /** The account being imported: a rule written here starts scoped to it. */
  accountId: number
  categories: Category[]
  tags: Tag[]
  onCreateCategory: (name: string) => Promise<Category | null>
  onCreateTag: (name: string) => Promise<Tag | null>
  onSaved: (saved: SlipSaved) => void
  onCancel: () => void
}) {
  const id = useId()
  const going = goingIn(row)
  const struck = row.skippedReason !== null
  // Prefilled from the row as it reads now — the household's correction included — but never from
  // the import's guessed Want: a guess is nobody's judgment, and must not become a rule's.
  const filing = going ? filingOf(row, correction) : null
  const guessed = row.needWantGuessed && correction?.needWant === undefined

  // A struck row opens on the branch that caught it; any other row on the rule, the answer that
  // reaches furthest. A one-off is offered only where there is a row going in to correct.
  const [reach, setReach] = useState<Reach>(struck ? 'skip' : 'rule')
  const [categoryId, setCategoryId] = useState<number | ''>(filing?.categoryId ?? '')
  const [needWant, setNeedWant] = useState<NeedWant | ''>(filing && !guessed ? filing.needWant : '')
  const [tagIds, setTagIds] = useState<number[]>(filing?.tagIds ?? [])
  // Matched against the description the row is showing: anything else would catch rows by text
  // the household never saw.
  const [match, setMatch] = useState<MatchDraft>({
    matchType: 'Contains',
    matchText: row.description ?? '',
    accountId,
  })
  const [creatingTag, setCreatingTag] = useState(false)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [saving, setSaving] = useState(false)
  const [matchError, setMatchError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const slipRef = useRef<HTMLFormElement>(null)

  const setsNothing = categoryId === '' && needWant === '' && tagIds.length === 0
  const refusesNothing = reach === 'rule' && setsNothing
  const busy = saving || creatingTag || creatingCategory

  // Escape leaves the answer unwritten, as it does on every correction slip.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const target = event.target as HTMLElement | null
      if (target?.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') === 'true') return
      onCancel()
    }
    const slip = slipRef.current
    slip?.addEventListener('keydown', handleKeyDown)
    return () => slip?.removeEventListener('keydown', handleKeyDown)
  }, [onCancel])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy || refusesNothing) return

    if (reach === 'one') {
      // Nothing re-reads but this row: a one-off has to feel cheaper than a rule.
      onSaved({
        reach: 'one',
        correction: correctionFrom(row, {
          categoryId: categoryId === '' ? null : categoryId,
          needWant: needWant === '' ? (filing?.needWant ?? 'Want') : needWant,
          tagIds,
        }),
      })
      return
    }

    if (match.matchText.trim() === '') {
      setMatchError('Type the words the rule should look for.')
      return
    }

    setMatchError(null)
    setError(null)
    setSaving(true)
    const scope = { accountId: match.accountId === '' ? null : match.accountId, matchText: match.matchText, matchType: match.matchType }
    try {
      if (reach === 'skip') {
        onSaved({ reach: 'skip', rule: await importApi.createIgnoreRule(scope) })
      } else {
        const rule = await importApi.createAssignmentRule({
          ...scope,
          categoryId: categoryId === '' ? null : categoryId,
          needWant: needWant === '' ? null : needWant,
          tagIds,
        })
        onSaved({ reach: 'rule', rule })
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setMatchError(ALREADY_WRITTEN)
      } else {
        setError(
          err instanceof ApiError && err.status === 404
            ? 'An account, category or tag this rule names no longer exists. Reload the page and try again.'
            : 'Failed to save the rule. Try again.',
        )
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="correction-slip row-slip" onSubmit={handleSubmit} noValidate ref={slipRef}>
      <div className="correction-head">
        <h3>What is this?</h3>
        <p>{row.description ?? 'This row has no description'}</p>
      </div>

      {/* The slip names every rule the row's margin collapsed to a count, and the rule that struck
          it — reachable from the very row it caught, in case it caught too much. */}
      {struck && (
        <p className="row-slip-rules">
          Skipped by the rule <strong>{row.skippedReason}</strong>. To let rows like this in, delete it on
          the <Link to="/import/rules">Import rules</Link> page.
        </p>
      )}
      {going && row.classifiedBy.length > 0 && (
        <p className="row-slip-rules">
          Filed by {row.classifiedBy.length === 1 ? 'the rule' : 'the rules'}{' '}
          {row.classifiedBy.map((rule, index) => (
            <span key={rule}>
              {index > 0 && (index === row.classifiedBy.length - 1 ? ' and ' : ', ')}
              <strong>{rule}</strong>
            </span>
          ))}
          .
        </p>
      )}

      {/* Disabled on the skip branch rather than hidden, so the slip does not resize under the cursor. */}
      <fieldset className="row-slip-is" disabled={reach === 'skip'}>
        <legend className="rule-lead">This row is</legend>
        <div className="rule-fields rule-assignments">
          <label htmlFor={`${id}-category`}>
            Category
            <CategoryCombobox
              id={`${id}-category`}
              categories={categories}
              value={categoryId}
              onChange={setCategoryId}
              onCreate={onCreateCategory}
              onBusyChange={setCreatingCategory}
              placeholder="No category"
            />
          </label>

          <label htmlFor={`${id}-needwant`}>
            Need or want
            <NeedWantSelect
              id={`${id}-needwant`}
              value={needWant}
              onChange={setNeedWant}
              placeholder={reach === 'one' ? 'As it is' : 'Leave unset'}
            />
          </label>

          <div className="correction-tags">
            <span className="correction-tags-label">Tags</span>
            <TagLine
              tags={tags}
              selectedIds={tagIds}
              onChange={setTagIds}
              onCreate={onCreateTag}
              onBusyChange={setCreatingTag}
            />
          </div>
        </div>
      </fieldset>

      <AppliesTo
        id={id}
        reach={reach}
        onReachChange={(next) => {
          setReach(next)
          setMatchError(null)
        }}
        offerOne={going}
        offerSkip
        match={match}
        onMatchChange={setMatch}
        accounts={accounts}
        matchError={matchError}
      />

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <div className="rule-actions">
        <button
          type="submit"
          disabled={busy || refusesNothing}
          aria-busy={busy || undefined}
          aria-describedby={refusesNothing ? `${id}-reason` : undefined}
        >
          Save
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        {refusesNothing && (
          <p className="rule-reason" id={`${id}-reason`}>
            Set a category, Need or Want, or a tag to save this rule
          </p>
        )}
      </div>
    </form>
  )
}
