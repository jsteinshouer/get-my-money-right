import type { AssignmentRule, IgnoreMatchType, PreviewRow, RowOverride, SecondLine } from '../../api/import'
import type { NeedWant } from '../../api/transactions'

/**
 * A one-off correction to one row of the pending import: only the fields the household changed.
 * A field that is absent is still the rules' to decide; `categoryId: null` is "no category", on
 * purpose. It belongs to this import alone and never touches a rule.
 */
export interface Correction {
  categoryId?: number | null
  needWant?: NeedWant
  tagIds?: number[]
}

/** How a row going in will be written: its category (or none), its Need/Want, its tags. */
export interface Filing {
  categoryId: number | null
  needWant: NeedWant
  tagIds: number[]
}

/** A row is going in when the rules gave it a filing: struck, duplicate and unreadable rows have none. */
export function goingIn(row: PreviewRow): boolean {
  return row.needWant !== null
}

/** The row as it will be written: the rules' filing, with the household's correction laid over it. */
export function filingOf(row: PreviewRow, correction?: Correction): Filing {
  return {
    categoryId: correction?.categoryId !== undefined ? correction.categoryId : row.categoryId,
    needWant: correction?.needWant ?? row.needWant ?? 'Want',
    tagIds: correction?.tagIds ?? row.tags.map((tag) => tag.id),
  }
}

/**
 * The correction that takes the row from what it is now to `chosen`: only the fields that differ
 * from the rules' filing, so a field the household left as it was stays the rules' to decide. Null
 * when nothing differs — a slip saved unchanged corrects nothing.
 */
export function correctionFrom(row: PreviewRow, chosen: Filing): Correction | null {
  const ruled = filingOf(row)
  const correction: Correction = {}
  if (chosen.categoryId !== ruled.categoryId) correction.categoryId = chosen.categoryId
  if (chosen.needWant !== ruled.needWant) correction.needWant = chosen.needWant
  if (!sameIds(chosen.tagIds, ruled.tagIds)) correction.tagIds = chosen.tagIds
  return Object.keys(correction).length > 0 ? correction : null
}

/**
 * A rule written from a row the household had corrected: the rule wins for the fields it sets, and
 * the correction keeps only the fields it left alone. Null when nothing is left of it.
 */
export function afterRule(correction: Correction, rule: AssignmentRule): Correction | null {
  const kept: Correction = { ...correction }
  if (rule.categoryId !== null) delete kept.categoryId
  if (rule.needWant !== null) delete kept.needWant
  if (rule.tags.length > 0) delete kept.tagIds
  return Object.keys(kept).length > 0 ? kept : null
}

/** The corrections as the confirm carries them: whole filings, and only for rows still going in. */
export function overridesFor(rows: PreviewRow[], corrections: ReadonlyMap<number, Correction>): RowOverride[] {
  return [...corrections].flatMap(([index, correction]) => {
    const row = rows[index]
    if (row === undefined || !goingIn(row)) return []
    return [{ row: index, ...filingOf(row, correction) }]
  })
}

/**
 * The counts with the household's corrections in them. Every row going in is in exactly one of the
 * three: filed by a rule, filed by the household, or landing with no category for review.
 */
export function tallyOf(rows: PreviewRow[], corrections: ReadonlyMap<number, Correction>) {
  let byRule = 0
  let byYou = 0
  let forReview = 0
  rows.forEach((row, index) => {
    if (!goingIn(row)) return
    const correction = corrections.get(index)
    const filing = filingOf(row, correction)
    if (filing.categoryId === null) forReview += 1
    else if (correction?.categoryId !== undefined) byYou += 1
    else byRule += 1
  })
  return { byRule, byYou, forReview }
}

export type Tally = ReturnType<typeof tallyOf>

/**
 * How a row going in will be filed, in the order every form shares: the marks — category (or its
 * absence), Need/Want, tags — then `for review` while it has no category, then the rules that
 * decided it, and last the household's own mark. A row whose correction overrides every field the
 * rules decided no longer cites them. Null for a row that is leaving.
 */
export function filedLine(
  row: PreviewRow,
  correction: Correction | undefined,
  names: { category: (id: number) => string | undefined; tag: (id: number) => string | undefined },
): (SecondLine & { corrected: boolean }) | null {
  if (!goingIn(row)) return null
  const filing = filingOf(row, correction)
  const categoryName =
    filing.categoryId === null ? 'No category' : (names.category(filing.categoryId) ?? row.categoryName ?? 'A category')
  const tagNames = filing.tagIds.map(
    (id) => names.tag(id) ?? row.tags.find((tag) => tag.id === id)?.name ?? 'a tag',
  )
  const cited = rulesStillDecide(row, correction) ? row.classifiedBy : []
  const citation = cited.length === 1 ? [cited[0]] : cited.length > 1 ? [`${cited.length} rules`] : []
  return {
    marks: [categoryName, filing.needWant, ...tagNames.map((name) => `+${name}`)],
    notes: [...(filing.categoryId === null ? ['for review'] : []), ...citation],
    corrected: correction !== undefined,
  }
}

/** Whether any field the rules decided for this row is still theirs once the correction is laid over it. */
function rulesStillDecide(row: PreviewRow, correction: Correction | undefined): boolean {
  if (correction === undefined) return true
  return (
    (row.categoryId !== null && correction.categoryId === undefined) ||
    (!row.needWantGuessed && correction.needWant === undefined) ||
    (row.tags.length > 0 && correction.tagIds === undefined)
  )
}

/**
 * Holding a rule up against a description, as the server does: case-insensitive text against the
 * description the preview prints. Used only to say how far a rule just written reaches in this file —
 * the file itself is always re-read through the server.
 */
export function ruleMatches(description: string | null, matchText: string, matchType: IgnoreMatchType): boolean {
  if (description === null || description.trim() === '') return false
  const haystack = description.toLocaleUpperCase()
  const needle = matchText.trim().toLocaleUpperCase()
  if (needle === '') return false
  if (matchType === 'StartsWith') return haystack.startsWith(needle)
  if (matchType === 'Equals') return haystack === needle
  return haystack.includes(needle)
}

/** How much of the file a rule just written takes hold of. */
export type Extent = 'none' | 'some' | 'every'

/**
 * How much of this file a rule just written takes hold of: `none` — said, so the save does not read
 * as a bug — or `every`, which for a file of more than one row means the rule is almost certainly too
 * broad. Only rows the rule can act on count: an assignment rule acts on rows going in, a skip rule on
 * every row not already struck — the strike wins over any rule written after it.
 */
export function extentOf(
  rows: PreviewRow[],
  rule: { accountId: number | null; matchText: string; matchType: IgnoreMatchType },
  kind: 'assign' | 'skip',
  fileAccountId: number,
): Extent {
  const candidates = rows.filter((row) => (kind === 'assign' ? goingIn(row) : row.skippedReason === null))
  const reached =
    rule.accountId !== null && rule.accountId !== fileAccountId
      ? 0
      : candidates.filter((row) => ruleMatches(row.description, rule.matchText, rule.matchType)).length
  if (reached === 0) return 'none'
  return reached === candidates.length && candidates.length > 1 ? 'every' : 'some'
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id))
}
