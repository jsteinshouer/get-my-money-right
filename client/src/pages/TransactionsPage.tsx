import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { accountsApi, type Account } from '../api/accounts'
import { ApiError } from '../api/client'
import { categoriesApi, type Category } from '../api/categories'
import { tagsApi, type Tag } from '../api/tags'
import { transactionsApi, type Transaction, type TransactionInput } from '../api/transactions'
import type { Correction } from '../components/CorrectionSlip'
import { TagCombobox } from '../components/TagCombobox'
import { AddTransaction } from './transactions/AddTransaction'
import { Entry } from './transactions/Entry'
import { Filters } from './transactions/Filters'
import { RuleNote } from './transactions/RuleNote'
import { useRuleNotes } from './transactions/useRuleNotes'
import { useTransactionFilters } from './transactions/useTransactionFilters'

export function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[] | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [correctingId, setCorrectingId] = useState<number | null>(null)
  const [correctionDirty, setCorrectionDirty] = useState(false)
  const [savingCorrection, setSavingCorrection] = useState(false)
  const [pendingCorrectId, setPendingCorrectId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<Transaction | null>(null)
  const [busyRowId, setBusyRowId] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [applying, setApplying] = useState(false)

  const [filters, setFilters] = useTransactionFilters()
  const ruleNotes = useRuleNotes(transactions)
  const shown = ruleNotes.shown
  const dismissAnsweredNotes = ruleNotes.dismissAnswered

  const loadTags = useCallback(async () => {
    setTags(await tagsApi.fetchAll())
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const [accountList, categoryList] = await Promise.all([accountsApi.fetchAll(true), categoriesApi.fetchAll()])
        setAccounts(accountList)
        setCategories(categoryList)
        await loadTags()
      } catch {
        setError('Failed to load accounts, categories or tags.')
      }
    })()
  }, [loadTags])

  const load = useCallback(async () => {
    try {
      setTransactions(
        await transactionsApi.fetchAll({
          accountId: filters.accountId || undefined,
          categoryId: filters.categoryId || undefined,
          dateFrom: filters.dateFrom || undefined,
          dateTo: filters.dateTo || undefined,
          needWant: filters.needWant || undefined,
          tagId: filters.tagId || undefined,
          uncategorized: filters.uncategorized || undefined,
        }),
      )
    } catch {
      setError('Failed to load transactions.')
    }
  }, [filters])

  useEffect(() => {
    void load()
  }, [load])

  // A selection only means anything against the list it was made on, so changing the filters drops
  // it. An answered rule note goes too; an unanswered offer stays with its entry.
  useEffect(() => {
    setSelectedIds([])
    dismissAnsweredNotes()
  }, [filters, dismissAnsweredNotes])

  async function createTag(name: string): Promise<Tag | null> {
    setError(null)
    try {
      const created = await tagsApi.create(name)
      await loadTags()
      return created
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? `A tag called “${name}” already exists.`
          : 'Failed to create the tag.',
      )
      return null
    }
  }

  /** The queue job: reclassify one field on an entry without entering a mode. */
  async function reclassify(transaction: Transaction, change: Partial<TransactionInput>) {
    setError(null)
    const categoryId = change.categoryId ?? transaction.categoryId
    if (categoryId === null) {
      // Filing it is the review: a Need/Want set on a row nobody has categorized would leave it in
      // the queue looking judged.
      setError(`Give “${transaction.description}” a category first. That is what takes it out of the review queue.`)
      return
    }
    setBusyRowId(transaction.id)
    try {
      await transactionsApi.update(transaction.id, {
        accountId: transaction.accountId,
        date: transaction.date,
        amount: transaction.amount,
        description: transaction.description,
        needWant: transaction.needWant,
        ...change,
        categoryId,
      })
      await load()
    } catch {
      setError('Failed to save that change.')
    } finally {
      setBusyRowId(null)
    }
  }

  function requestCorrection(transactionId: number) {
    if (correctingId !== null && correctingId !== transactionId && correctionDirty) {
      // Unsaved corrections used to vanish without a word when another entry was opened.
      setPendingCorrectId(transactionId)
      return
    }
    ruleNotes.dismissAnswered()
    setCorrectingId(transactionId)
  }

  async function saveCorrection(transaction: Transaction, correction: Correction) {
    setError(null)
    setSavingCorrection(true)
    const at = shown?.findIndex((t) => t.id === transaction.id) ?? 0
    try {
      await transactionsApi.update(transaction.id, correction.input)
    } catch (err) {
      setSavingCorrection(false)
      const why =
        err instanceof ApiError && err.status === 409
          ? 'That account or category no longer exists.'
          : 'Failed to save the correction.'
      if (!correction.rule) {
        setError(why)
        return
      }
      // The rule is written either way, and its offer is the only way it will ever reach the ledger,
      // so the offer is still made. The slip closes, so trying again is a plain correction rather
      // than the same rule refused as already written.
      setError(`The rule is saved for future imports, but the entry itself was not corrected. ${why} Correct it again.`)
      setCorrectingId(null)
      setCorrectionDirty(false)
      ruleNotes.open(transaction, at, correction.rule)
      await load()
      return
    }

    // Tags live behind their own assign/remove endpoints, so only what actually changed is sent.
    // The entry itself is saved by this point, so a failure here still closes the slip and
    // reloads: the ledger then shows which tag changes stuck.
    try {
      await Promise.all([
        ...correction.tagIds
          .filter((id) => !transaction.tagIds.includes(id))
          .map((id) => tagsApi.assign(transaction.id, id)),
        ...transaction.tagIds
          .filter((id) => !correction.tagIds.includes(id))
          .map((id) => tagsApi.remove(transaction.id, id)),
      ])
    } catch {
      setError('The entry was corrected, but its tags could not all be updated.')
    } finally {
      // Opened only once the tags have settled: the note counts on arrival, and this entry's own tags
      // are part of what it counts.
      if (correction.rule) {
        ruleNotes.open({ ...transaction, ...correction.input, tagIds: correction.tagIds }, at, correction.rule)
      }
      setSavingCorrection(false)
      setCorrectingId(null)
      setCorrectionDirty(false)
      await Promise.all([load(), loadTags()])
    }
  }

  async function confirmDelete(transaction: Transaction) {
    setError(null)
    setNotice(null)
    setDeleting(null)
    try {
      await transactionsApi.delete(transaction.id)
      setNotice(`Deleted “${transaction.description}” of ${transaction.amount.toFixed(2)} on ${transaction.date}.`)
      if (correctingId === transaction.id) setCorrectingId(null)
      await load()
    } catch {
      setError('Failed to delete the transaction.')
    }
  }

  async function applyTagToSelection(tag: Tag) {
    setError(null)
    setNotice(null)
    setApplying(true)
    try {
      const result = await tagsApi.assignToMany(tag.id, selectedIds)
      // Counted, never silent: the household is told what the batch changed and what it left.
      const already = result.alreadyTaggedCount > 0 ? ` ${result.alreadyTaggedCount} already carried it.` : ''
      setNotice(
        `Tagged ${result.assignedCount} ${result.assignedCount === 1 ? 'transaction' : 'transactions'} “${tag.name}”.${already}`,
      )
      setSelectedIds([])
      await Promise.all([load(), loadTags()])
    } catch {
      setError('Failed to tag the selected transactions.')
    } finally {
      setApplying(false)
    }
  }

  function accountName(accountId: number) {
    return accounts.find((a) => a.id === accountId)?.name ?? 'Unknown account'
  }

  function tagNames(tagIds: number[]) {
    return tagIds
      .map((tagId) => tags.find((t) => t.id === tagId)?.name)
      .filter((name): name is string => name !== undefined)
  }

  const total = useMemo(() => (shown ?? []).reduce((sum, transaction) => sum + transaction.amount, 0), [shown])

  const allSelected = shown !== null && shown.length > 0 && selectedIds.length === shown.length
  const pendingCorrectTarget = shown?.find((t) => t.id === pendingCorrectId) ?? null

  return (
    <>
      <h1>Transactions</h1>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}

      {deleting !== null && (
        <div className="confirm" role="alertdialog" aria-labelledby="confirm-delete-transaction">
          <p id="confirm-delete-transaction">
            Delete “{deleting.description}” — {deleting.amount.toFixed(2)} on {deleting.date}? This removes the entry
            from the ledger for good.
          </p>
          <div className="confirm-actions">
            <button className="contrast" onClick={() => void confirmDelete(deleting)}>
              Delete entry
            </button>
            <button className="secondary" onClick={() => setDeleting(null)}>
              Keep it
            </button>
          </div>
        </div>
      )}

      {pendingCorrectTarget !== null && (
        <div className="confirm" role="alertdialog" aria-labelledby="confirm-discard-correction">
          <p id="confirm-discard-correction">
            You have an unsaved correction open. Discard it and correct “{pendingCorrectTarget.description}” instead?
          </p>
          <div className="confirm-actions">
            <button
              className="contrast"
              onClick={() => {
                setCorrectingId(pendingCorrectTarget.id)
                setCorrectionDirty(false)
                setPendingCorrectId(null)
              }}
            >
              Discard and move on
            </button>
            <button className="secondary" onClick={() => setPendingCorrectId(null)}>
              Keep correcting
            </button>
          </div>
        </div>
      )}

      <Filters filters={filters} onChange={setFilters} accounts={accounts} categories={categories} tags={tags} />

      {selectedIds.length > 0 && (
        <div className="selection-bar" role="region" aria-label="Tag the selected transactions">
          <p className="selection-count">{selectedIds.length} selected</p>
          <TagCombobox
            label="Tag the selected transactions"
            placeholder="Write a tag to apply…"
            tags={tags}
            disabled={applying}
            onPick={(tag) => void applyTagToSelection(tag)}
            onCreate={createTag}
          />
          <button className="secondary" onClick={() => setSelectedIds([])}>
            Clear selection
          </button>
        </div>
      )}

      {shown === null ? (
        <p aria-busy="true">Loading…</p>
      ) : shown.length === 0 ? (
        <p>
          {filters.uncategorized
            ? 'Nothing is waiting for a category.'
            : 'No transactions match the current filters.'}
        </p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col" className="col-select">
                  <input
                    type="checkbox"
                    aria-label="Select all transactions"
                    checked={allSelected}
                    onChange={(e) => setSelectedIds(e.target.checked ? shown.map((t) => t.id) : [])}
                  />
                </th>
                <th scope="col" className="col-date">Date</th>
                <th scope="col" className="col-account">Account</th>
                <th scope="col">Category</th>
                <th scope="col">Description</th>
                <th scope="col" className="money">Amount</th>
                <th scope="col" className="col-needwant">Need/Want</th>
                <th scope="col" className="col-tags">Tags</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((transaction) => (
                <Fragment key={transaction.id}>
                  <Entry
                    transaction={transaction}
                    accounts={accounts}
                    categories={categories}
                    tags={tags}
                    accountName={accountName}
                    tagNames={tagNames}
                    busy={busyRowId === transaction.id}
                    correcting={correctingId === transaction.id}
                    selected={selectedIds.includes(transaction.id)}
                    savingCorrection={savingCorrection}
                    onSelect={(checked) =>
                      setSelectedIds(
                        checked
                          ? [...selectedIds, transaction.id]
                          : selectedIds.filter((id) => id !== transaction.id),
                      )
                    }
                    onReclassify={reclassify}
                    onCorrect={() => requestCorrection(transaction.id)}
                    onCancelCorrection={() => {
                      setCorrectingId(null)
                      setCorrectionDirty(false)
                    }}
                    onDirtyChange={setCorrectionDirty}
                    onSaveCorrection={(correction) => void saveCorrection(transaction, correction)}
                    onCreateTag={createTag}
                    onDelete={() => setDeleting(transaction)}
                  />
                  {ruleNotes.notesFor(transaction.id).map((note) => (
                    <RuleNote key={note.rule.id} rule={note.rule} onAnswered={ruleNotes.markAnswered} onApplied={load} />
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className="ledger-close">
                <td className="col-select" />
                <td colSpan={4}>
                  {shown.length} {shown.length === 1 ? 'entry' : 'entries'} shown
                </td>
                <td className="money">{total.toFixed(2)}</td>
                <td className="col-needwant" />
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <AddTransaction accounts={accounts} categories={categories} onError={setError} onAdded={load} />
    </>
  )
}
