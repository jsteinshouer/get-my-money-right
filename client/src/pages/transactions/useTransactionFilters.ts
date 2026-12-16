import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { NeedWant } from '../../api/transactions'

export interface TransactionFilters {
  accountId: number | ''
  categoryId: number | ''
  dateFrom: string
  dateTo: string
  needWant: NeedWant | ''
  tagId: number | ''
  /**
   * The review queue is a way of filtering by category — by the absence of one — so it shares the
   * category filter rather than earning a control of its own.
   */
  uncategorized: boolean
}

/**
 * The ledger spread links here with a category and month already chosen, so the filters start from
 * the URL rather than empty.
 */
export function useTransactionFilters() {
  const [searchParams] = useSearchParams()
  return useState<TransactionFilters>(() => {
    const numberParam = (key: string): number | '' => {
      const raw = Number(searchParams.get(key))
      return Number.isInteger(raw) && raw > 0 ? raw : ''
    }
    const needWant = searchParams.get('needWant')
    return {
      accountId: numberParam('accountId'),
      categoryId: numberParam('categoryId'),
      dateFrom: searchParams.get('dateFrom') ?? '',
      dateTo: searchParams.get('dateTo') ?? '',
      needWant: needWant === 'Need' || needWant === 'Want' ? needWant : '',
      tagId: numberParam('tagId'),
      uncategorized: searchParams.get('uncategorized') === 'true',
    }
  })
}
