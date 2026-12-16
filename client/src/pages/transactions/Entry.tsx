import type { Account } from '../../api/accounts'
import type { Category } from '../../api/categories'
import type { Tag } from '../../api/tags'
import type { Transaction, TransactionInput } from '../../api/transactions'
import { CategorySelect } from '../../components/CategorySelect'
import { CorrectionSlip, type Correction } from '../../components/CorrectionSlip'
import { NeedWantSelect } from '../../components/NeedWantSelect'
import { COLUMN_COUNT } from './columns'

/** One line of the ledger, and — while it is being corrected — the slip written beneath it. */
export function Entry({
  transaction,
  accounts,
  categories,
  tags,
  accountName,
  tagNames,
  busy,
  correcting,
  selected,
  savingCorrection,
  onSelect,
  onReclassify,
  onCorrect,
  onCancelCorrection,
  onDirtyChange,
  onSaveCorrection,
  onCreateTag,
  onDelete,
}: {
  transaction: Transaction
  accounts: Account[]
  categories: Category[]
  tags: Tag[]
  accountName: (accountId: number) => string
  tagNames: (tagIds: number[]) => string[]
  busy: boolean
  correcting: boolean
  selected: boolean
  savingCorrection: boolean
  onSelect: (checked: boolean) => void
  onReclassify: (transaction: Transaction, change: Partial<TransactionInput>) => void
  onCorrect: () => void
  onCancelCorrection: () => void
  onDirtyChange: (dirty: boolean) => void
  onSaveCorrection: (correction: Correction) => void
  onCreateTag: (name: string) => Promise<Tag | null>
  onDelete: () => void
}) {
  return (
    <>
      <tr data-selected={selected} data-correcting={correcting} aria-busy={busy}>
        <td className="col-select">
          <input
            type="checkbox"
            aria-label={`Select ${transaction.description}`}
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </td>
        <td className="col-date">{transaction.date}</td>
        <td className="col-account">{accountName(transaction.accountId)}</td>
        {/* Category and Need/Want carry the queue: an imported entry arrives with everything
            else already right, so these two change in place rather than through a form. */}
        <td>
          <CategorySelect
            label={`Category for ${transaction.description}`}
            categories={categories}
            value={transaction.categoryId ?? ''}
            onChange={(categoryId) => categoryId !== '' && onReclassify(transaction, { categoryId })}
            placeholder="No category"
            required
          />
        </td>
        <td>{transaction.description}</td>
        <td className="money">{transaction.amount.toFixed(2)}</td>
        <td className="col-needwant">
          <NeedWantSelect
            label={`Need or Want for ${transaction.description}`}
            value={transaction.needWant}
            onChange={(needWant) => needWant !== '' && onReclassify(transaction, { needWant })}
            required
          />
        </td>
        <td className="col-tags">
          {transaction.tagIds.length === 0 ? (
            <span className="tag-none">—</span>
          ) : (
            <ul className="tag-marks">
              {tagNames(transaction.tagIds).map((name) => (
                <li key={name}>
                  <span className="tag-mark">{name}</span>
                </li>
              ))}
            </ul>
          )}
        </td>
        <td>
          <button className="secondary" aria-expanded={correcting} onClick={onCorrect}>
            Correct
          </button>{' '}
          <button className="contrast" onClick={onDelete}>
            Delete
          </button>
        </td>
      </tr>

      {correcting && (
        <CorrectionSlip
          transaction={transaction}
          accounts={accounts}
          categories={categories}
          tags={tags}
          columnCount={COLUMN_COUNT}
          saving={savingCorrection}
          onCreateTag={onCreateTag}
          onDirtyChange={onDirtyChange}
          onCancel={onCancelCorrection}
          onSave={onSaveCorrection}
        />
      )}
    </>
  )
}
