import { ApiError, apiClient } from './client'
import type { NeedWant } from './transactions'

/** The five roles a CSV column can be given, plus the absence of one. */
export type ColumnRole = 'date' | 'description' | 'amount' | 'debit' | 'credit' | null

export interface SavedMapping {
  dateColumn: string
  descriptionColumn: string
  amountColumn: string | null
  debitColumn: string | null
  creditColumn: string | null
  dateFormat: string
  delimiter: string
  hasHeaderRow: boolean
  updatedAt: string
}

export interface UploadPreview {
  token: string
  accountId: number
  fileName: string
  columns: string[]
  sampleRows: string[][]
  delimiter: string
  hasHeaderRow: boolean
  dateFormat: string
  saved: SavedMapping | null
  /** Columns the saved mapping names that this file no longer has. */
  missingColumns: string[]
}

export interface ReadingRow {
  date: string | null
  description: string | null
  amount: number | null
  error: string | null
}

export interface Reading {
  columns: string[]
  sampleRows: string[][]
  rows: ReadingRow[]
}

/** How a rule's words are held up against a row's description. */
export type IgnoreMatchType = 'Contains' | 'StartsWith' | 'Equals'

export interface IgnoreRule {
  id: number
  /** Null for a rule that applies to every account. */
  accountId: number | null
  accountName: string | null
  matchText: string
  matchType: IgnoreMatchType
  isActive: boolean
}

export interface IgnoreRuleInput {
  accountId: number | null
  matchText: string
  matchType: IgnoreMatchType
}

/**
 * A rule that says what a row *is*: any mix of category, Need/Want and tags, never none. Scoped and
 * matched exactly as an ignore rule is.
 */
export interface AssignmentRule {
  id: number
  /** Null for a rule that applies to every account. */
  accountId: number | null
  accountName: string | null
  matchText: string
  matchType: IgnoreMatchType
  categoryId: number | null
  categoryName: string | null
  needWant: NeedWant | null
  tags: { id: number; name: string }[]
  isActive: boolean
}

export interface AssignmentRuleInput {
  accountId: number | null
  matchText: string
  matchType: IgnoreMatchType
  categoryId: number | null
  needWant: NeedWant | null
  tagIds: number[]
}

/** What a rule assigns, as the rules page reads it back: "Groceries · Need · +Vacation 2026". */
export function describeAssignments(rule: AssignmentRule): string {
  return [rule.categoryName, rule.needWant, ...rule.tags.map((tag) => `+${tag.name}`)]
    .filter((part): part is string => part !== null)
    .join(' · ')
}

/**
 * A row carries at most one reason for leaving. A non-null `skippedReason` is the strike, and it
 * silences `error`: the row is leaving anyway. `isDuplicate` is only ever set on a readable,
 * unstruck row — one the ledger already holds.
 *
 * A row going in carries what it will be written as — its category (or none), its Need/Want and
 * its tags — and `classifiedBy` names every rule that decided any of it, the way `skippedReason`
 * names the rule that struck a row. A row that is leaving has a null `needWant` and nothing else.
 * `needWantGuessed` says no rule judged its Need/Want: the Want it carries is the import's guess.
 */
export interface PreviewRow {
  date: string | null
  description: string | null
  amount: number | null
  error: string | null
  skippedReason: string | null
  isDuplicate: boolean
  categoryId: number | null
  categoryName: string | null
  needWant: NeedWant | null
  tags: { id: number; name: string }[]
  classifiedBy: string[]
  needWantGuessed: boolean
}

export interface FullPreview {
  rows: PreviewRow[]
  willImportCount: number
  skippedCount: number
  duplicateCount: number
  errorCount: number
  /** Rows going in that a rule gives a category. */
  categorizedCount: number
  /** Rows going in with no category: the review queue they will join. */
  forReviewCount: number
}

/**
 * A row's second line, in two registers: the marks — what the row is or will be written as — set in
 * tracked caps, then the notes — why — set as written, so the eye can tell the filing from the reason.
 */
export interface SecondLine {
  marks: string[]
  notes: string[]
}

/**
 * A one-off correction carried into the import: what row `row` (its place in the file, as the preview
 * printed it) is written as instead of what the rules decided. The whole of it — a null category is
 * "no category", on purpose. It never touches a rule.
 */
export interface RowOverride {
  row: number
  categoryId: number | null
  needWant: NeedWant
  tagIds: number[]
}

/**
 * A rule held up against the ledger before it touches it: how many stored transactions it matches,
 * and how many of those it would change. They differ where someone has already filed a match.
 */
export interface ExistingMatches {
  matching: number
  wouldChange: number
}

/** What a confirmed import wrote, and what it left out and why. */
export interface ImportResult {
  imported: number
  skippedIgnored: number
  skippedDuplicate: number
}

/** The three kinds of match, said the way the slip reads them out: "contains AUTOPAY". */
export const matchTypes: { value: IgnoreMatchType; label: string }[] = [
  { value: 'Contains', label: 'contains' },
  { value: 'StartsWith', label: 'starts with' },
  { value: 'Equals', label: 'is' },
]

export function matchTypeLabel(value: IgnoreMatchType): string {
  return matchTypes.find((t) => t.value === value)?.label ?? 'contains'
}

export interface MappingDraft {
  delimiter: string
  hasHeaderRow: boolean
  dateFormat: string
  dateColumn: string | null
  descriptionColumn: string | null
  amountColumn: string | null
  debitColumn: string | null
  creditColumn: string | null
}

/** The formats the server will read, in the words a household member uses for them. */
export const dateFormats: { value: string; label: string }[] = [
  { value: 'yyyy-MM-dd', label: 'year-month-day (2026-08-14)' },
  { value: 'MM/dd/yyyy', label: 'month/day/year (08/14/2026)' },
  { value: 'M/d/yyyy', label: 'month/day/year, no leading zeros (8/14/2026)' },
  { value: 'dd/MM/yyyy', label: 'day/month/year (14/08/2026)' },
  { value: 'd/M/yyyy', label: 'day/month/year, no leading zeros (14/8/2026)' },
  { value: 'yyyy/MM/dd', label: 'year/month/day (2026/08/14)' },
  { value: 'MM-dd-yyyy', label: 'month-day-year (08-14-2026)' },
  { value: 'dd-MM-yyyy', label: 'day-month-year (14-08-2026)' },
  { value: 'dd.MM.yyyy', label: 'day.month.year (14.08.2026)' },
  { value: 'd.M.yyyy', label: 'day.month.year, no leading zeros (14.8.2026)' },
  { value: 'MM/dd/yy', label: 'month/day/two-digit year (08/14/26)' },
  { value: 'M/d/yy', label: 'month/day/two-digit year, no leading zeros (8/14/26)' },
]

export const delimiters: { value: string; label: string }[] = [
  { value: ',', label: 'Comma' },
  { value: ';', label: 'Semicolon' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: 'Pipe' },
]

export function delimiterLabel(value: string): string {
  return delimiters.find((d) => d.value === value)?.label.toLowerCase() ?? 'comma'
}

export function dateFormatLabel(value: string): string {
  return dateFormats.find((f) => f.value === value)?.label ?? value
}

async function uploadPreview(accountId: number, file: File): Promise<UploadPreview> {
  const body = new FormData()
  body.append('accountId', String(accountId))
  body.append('file', file)

  // Multipart, so this one bypasses apiClient's JSON body handling.
  const response = await fetch('/api/import/preview', { method: 'POST', credentials: 'include', body })

  if (!response.ok) {
    throw new ApiError(response.status, await problemDetail(response))
  }

  return (await response.json()) as UploadPreview
}

/** The server names the problem with the file; keep its wording rather than inventing our own. */
async function problemDetail(response: Response): Promise<string> {
  try {
    const problem = (await response.json()) as { errors?: Record<string, string[]>; detail?: string }
    const firstField = problem.errors && Object.values(problem.errors)[0]
    if (firstField?.length) {
      return firstField[0]
    }
    if (problem.detail) {
      return problem.detail
    }
  } catch {
    // A response that isn't ProblemDetails falls through to the generic wording below.
  }
  return response.status === 404
    ? 'That account no longer exists.'
    : 'That file could not be read as a CSV.'
}

/**
 * What a 404 on a held upload means. Since a member's newer upload for the same account replaces
 * their earlier one, that is said alongside expiry — it is the common cause, and the fix is the same.
 */
export const UPLOAD_NOT_HELD =
  'This upload is no longer held — it expired, or you have uploaded a newer file for this account since. Choose the file again to carry on.'

/** A rule refused for repeating one already written (a 409), said at its words. */
export const RULE_ALREADY_WRITTEN = 'That rule is already written — same words, same kind of match, same accounts.'

/**
 * Writes the held file as transactions, through the account's saved mapping, with the household's
 * one-off corrections from the preview in place of what the rules decided. Like the upload, a
 * refusal carries the server's own sentence — "2 rows could not be read…" — so it bypasses
 * apiClient to keep it.
 */
async function confirm(token: string, overrides: RowOverride[] = []): Promise<ImportResult> {
  const response = await fetch(`/api/import/previews/${token}/confirm`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overrides }),
  })

  if (!response.ok) {
    throw new ApiError(
      response.status,
      response.status === 404 ? UPLOAD_NOT_HELD : await problemDetail(response),
    )
  }

  return (await response.json()) as ImportResult
}

export const importApi = {
  uploadPreview,
  fetchMapping: (accountId: number) => apiClient.get<SavedMapping>(`/import/mappings/${accountId}`),
  readPreview: (token: string, draft: MappingDraft) =>
    apiClient.post<Reading>(`/import/previews/${token}/reading`, draft),
  /** Station 3: the whole file, with the rows an active rule catches marked and counted. */
  readAllRows: (token: string, draft: MappingDraft) =>
    apiClient.post<FullPreview>(`/import/previews/${token}/rows`, draft),
  confirm,
  fetchIgnoreRules: () => apiClient.get<IgnoreRule[]>('/import/ignore-rules'),
  createIgnoreRule: (input: IgnoreRuleInput) => apiClient.post<IgnoreRule>('/import/ignore-rules', input),
  deleteIgnoreRule: (id: number) => apiClient.delete<void>(`/import/ignore-rules/${id}`),
  fetchAssignmentRules: () => apiClient.get<AssignmentRule[]>('/import/assignment-rules'),
  createAssignmentRule: (input: AssignmentRuleInput) =>
    apiClient.post<AssignmentRule>('/import/assignment-rules', input),
  deleteAssignmentRule: (id: number) => apiClient.delete<void>(`/import/assignment-rules/${id}`),
  countExistingMatches: (ruleId: number) =>
    apiClient.get<ExistingMatches>(`/import/assignment-rules/${ruleId}/existing-matches`),
  /** The one path by which a rule touches stored transactions (ADR-0002). Changes exactly what the count counted. */
  applyToExisting: (ruleId: number) =>
    apiClient.post<{ changed: number }>(`/import/assignment-rules/${ruleId}/apply-to-existing`),
  saveMapping: (accountId: number, draft: MappingDraft) =>
    apiClient.put<SavedMapping>(`/import/mappings/${accountId}`, {
      dateColumn: draft.dateColumn,
      descriptionColumn: draft.descriptionColumn,
      amountColumn: draft.amountColumn,
      debitColumn: draft.debitColumn,
      creditColumn: draft.creditColumn,
      dateFormat: draft.dateFormat,
      delimiter: draft.delimiter,
      hasHeaderRow: draft.hasHeaderRow,
    }),
}
