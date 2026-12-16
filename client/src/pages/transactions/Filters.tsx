import type { Account } from '../../api/accounts'
import type { Category } from '../../api/categories'
import type { Tag } from '../../api/tags'
import { AccountSelect } from '../../components/AccountSelect'
import { NeedWantSelect } from '../../components/NeedWantSelect'
import { TagSelect } from '../../components/TagSelect'
import type { TransactionFilters } from './useTransactionFilters'

export function Filters({
  filters,
  onChange,
  accounts,
  categories,
  tags,
}: {
  filters: TransactionFilters
  onChange: (filters: TransactionFilters) => void
  accounts: Account[]
  categories: Category[]
  tags: Tag[]
}) {
  return (
    <article>
      <h2>Filters</h2>
      <div className="grid">
        <label htmlFor="filter-account">
          Filter by account
          <AccountSelect
            id="filter-account"
            accounts={accounts}
            value={filters.accountId}
            onChange={(accountId) => onChange({ ...filters, accountId })}
            includeAllOption
          />
        </label>
        <label htmlFor="filter-category">
          Filter by category
          <select
            id="filter-category"
            value={filters.uncategorized ? 'none' : filters.categoryId}
            onChange={(e) => {
              const value = e.target.value
              onChange({
                ...filters,
                uncategorized: value === 'none',
                categoryId: value === '' || value === 'none' ? '' : Number(value),
              })
            }}
          >
            <option value="">All categories</option>
            <option value="none">No category — the review queue</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="filter-need-want">
          Filter by Need/Want
          <NeedWantSelect
            id="filter-need-want"
            value={filters.needWant}
            onChange={(needWant) => onChange({ ...filters, needWant })}
            includeAllOption
          />
        </label>
      </div>
      <div className="grid">
        <label htmlFor="filter-tag">
          Filter by tag
          <TagSelect id="filter-tag" tags={tags} value={filters.tagId} onChange={(tagId) => onChange({ ...filters, tagId })} />
        </label>
        <label htmlFor="filter-date-from">
          From
          <input
            id="filter-date-from"
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
          />
        </label>
        <label htmlFor="filter-date-to">
          To
          <input
            id="filter-date-to"
            type="date"
            value={filters.dateTo}
            onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
          />
        </label>
      </div>
    </article>
  )
}
