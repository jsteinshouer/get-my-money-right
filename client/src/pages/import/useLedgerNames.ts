import { useCallback, useEffect, useState } from 'react'
import { categoriesApi, type Category } from '../../api/categories'
import { ApiError } from '../../api/client'
import { tagsApi, type Tag } from '../../api/tags'

/**
 * The household's categories and tags, for answering "what is this?" at a preview row — and the
 * ability to write a new one on the spot, so the first rule of a fresh ledger is not a trip to
 * another page. A failure to load or create is said once, in `error`.
 */
export function useLedgerNames() {
  const [categories, setCategories] = useState<Category[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [error, setError] = useState<string | null>(null)

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await categoriesApi.fetchAll())
    } catch {
      setError('Failed to load categories.')
    }
  }, [])

  const loadTags = useCallback(async () => {
    try {
      setTags(await tagsApi.fetchAll())
    } catch {
      setError('Failed to load tags.')
    }
  }, [])

  useEffect(() => {
    void loadCategories()
    void loadTags()
  }, [loadCategories, loadTags])

  const createCategory = useCallback(
    async (name: string): Promise<Category | null> => {
      setError(null)
      try {
        const created = await categoriesApi.create(name)
        await loadCategories()
        return created
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 409
            ? `A category called “${name}” already exists.`
            : 'Failed to create the category.',
        )
        return null
      }
    },
    [loadCategories],
  )

  const createTag = useCallback(
    async (name: string): Promise<Tag | null> => {
      setError(null)
      try {
        const created = await tagsApi.create(name)
        await loadTags()
        return created
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 409 ? `A tag called “${name}” already exists.` : 'Failed to create the tag.',
        )
        return null
      }
    },
    [loadTags],
  )

  return { categories, tags, error, createCategory, createTag }
}
