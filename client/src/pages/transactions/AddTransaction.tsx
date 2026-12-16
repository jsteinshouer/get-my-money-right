import { useState, type FormEvent } from 'react'
import type { Account } from '../../api/accounts'
import { ApiError } from '../../api/client'
import type { Category } from '../../api/categories'
import { transactionsApi, type NeedWant } from '../../api/transactions'
import { AccountSelect } from '../../components/AccountSelect'
import { CategorySelect } from '../../components/CategorySelect'
import { NeedWantSelect } from '../../components/NeedWantSelect'

const emptyForm = {
  accountId: '' as number | '',
  categoryId: '' as number | '',
  date: new Date().toISOString().slice(0, 10),
  amount: '',
  description: '',
  needWant: '' as NeedWant | '',
}

export function AddTransaction({
  accounts,
  categories,
  onError,
  onAdded,
}: {
  accounts: Account[]
  categories: Category[]
  /** Null clears the page's error as the entry is sent. */
  onError: (message: string | null) => void
  onAdded: () => Promise<void>
}) {
  const [form, setForm] = useState(emptyForm)
  const [adding, setAdding] = useState(false)

  async function handleAdd(event: FormEvent) {
    event.preventDefault()
    if (form.accountId === '' || form.categoryId === '' || form.needWant === '') {
      return
    }

    onError(null)
    setAdding(true)
    try {
      await transactionsApi.create({
        accountId: form.accountId,
        categoryId: form.categoryId,
        date: form.date,
        amount: Number(form.amount),
        description: form.description,
        needWant: form.needWant,
      })
      setForm(emptyForm)
      await onAdded()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onError('That account or category no longer exists.')
      } else {
        onError('Failed to add the transaction.')
      }
    } finally {
      setAdding(false)
    }
  }

  return (
    <article>
      <h2>Add a transaction</h2>
      <form onSubmit={handleAdd}>
        {/* Ledger order, the same order the correction slip uses. */}
        <div className="grid">
          <label htmlFor="new-transaction-date">
            Date
            <input
              id="new-transaction-date"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              required
            />
          </label>
          <label htmlFor="new-transaction-account">
            Account
            <AccountSelect
              id="new-transaction-account"
              accounts={accounts.filter((a) => a.isActive)}
              value={form.accountId}
              onChange={(accountId) => setForm({ ...form, accountId })}
              required
            />
          </label>
          <label htmlFor="new-transaction-category">
            Category
            <CategorySelect
              id="new-transaction-category"
              categories={categories}
              value={form.categoryId}
              onChange={(categoryId) => setForm({ ...form, categoryId })}
              required
            />
          </label>
        </div>
        <div className="grid">
          <label htmlFor="new-transaction-description">
            Description
            <input
              id="new-transaction-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </label>
          <label htmlFor="new-transaction-amount">
            Amount
            <input
              id="new-transaction-amount"
              type="number"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              required
            />
            <small>Negative for money out, positive for money in.</small>
          </label>
          <label htmlFor="new-transaction-need-want">
            Need/Want
            <NeedWantSelect
              id="new-transaction-need-want"
              value={form.needWant}
              onChange={(needWant) => setForm({ ...form, needWant })}
              required
            />
          </label>
        </div>
        <button type="submit" aria-busy={adding} disabled={adding}>
          Add transaction
        </button>
      </form>
    </article>
  )
}
