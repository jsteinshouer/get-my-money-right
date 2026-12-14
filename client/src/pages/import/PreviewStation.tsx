import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Account } from '../../api/accounts'
import { importApi, matchTypeLabel, type ImportResult, type MappingDraft, type UploadPreview } from '../../api/import'
import { transactionsApi } from '../../api/transactions'
import { afterRule, filedLine, overridesFor, reachOf, tallyOf, type Correction } from './corrections'
import { importFailure } from './failures'
import { ImportedClose, PreviewClose } from './PreviewClose'
import { ReadingLine } from './ReadingLine'
import { RowSlip, type SlipSaved } from './RowSlip'
import { SecondLineText } from './SecondLineText'
import { useLedgerNames } from './useLedgerNames'
import { usePreviewReading } from './usePreviewReading'

/** Said in the slip's place after a rule is saved, when how far it reached is worth a line. */
interface SlipNote {
  row: number
  reach: 'none' | 'every'
  rule: string
}

/**
 * Station 3: the whole file, read as the app would store it. The same block the Map step prints
 * under its double rule, carrying every row — and, under the rule, the counts that are the point of
 * the screen, closed by the one action that writes them. After the import the same close prints
 * what was written.
 */
export function PreviewStation({
  accounts,
  preview,
  draft,
  onFocusHeading,
  onImported,
  onBack,
  onStartOver,
}: {
  accounts: Account[]
  preview: UploadPreview
  draft: MappingDraft
  /** Where focus goes when a Try again answered a failure that was not about a rule. */
  onFocusHeading: () => void
  onImported: () => void
  onBack: () => void
  onStartOver: () => void
}) {
  const { accountId, fileName } = preview
  const { rows, failure, stale, rereading, justStruck, focusRow, rereadRow, ruleSaved, retry, focused, focusOn } =
    usePreviewReading(preview.token, draft)
  const names = useLedgerNames()

  const [slipRow, setSlipRow] = useState<number | null>(null)
  const [slipNote, setSlipNote] = useState<SlipNote | null>(null)
  /** The household's one-off corrections, by row: this import's alone, carried into the confirm. */
  const [corrections, setCorrections] = useState<ReadonlyMap<number, Correction>>(new Map())
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  /** The account's review queue after the import: the count the memo's link actually opens. */
  const [waiting, setWaiting] = useState(0)

  const readingRef = useRef<HTMLElement>(null)

  // After a rule is written the slip closes under the cursor; focus goes back to the row it was
  // written from, which now carries its strike and the rule's name.
  useEffect(() => {
    if (focusRow === null || rows === null) {
      return
    }
    readingRef.current?.querySelector<HTMLElement>(`[data-entry="${focusRow}"]`)?.focus()
    focused()
  }, [focusRow, rows, focused])

  const tally = useMemo(() => tallyOf(rows?.rows ?? [], corrections), [rows, corrections])

  function correct(row: number, correction: Correction | null) {
    setCorrections((current) => {
      const next = new Map(current)
      if (correction === null) next.delete(row)
      else next.set(row, correction)
      return next
    })
  }

  function openSlip(row: number) {
    setSlipNote(null)
    setSlipRow(slipRow === row ? null : row)
  }

  /**
   * No confirmation line: the row re-reading and the tally re-counting is the confirmation. Only
   * when a rule reaches nothing in this file, or everything, is that said where the slip was.
   */
  function handleSlipSaved(saved: SlipSaved) {
    const row = slipRow
    setSlipRow(null)
    if (row === null || rows === null) return

    if (saved.reach === 'one') {
      correct(row, saved.correction)
      focusOn(row)
      return
    }

    // The rule wins on its own row for the fields it sets; the household's correction keeps the rest.
    const correction = corrections.get(row)
    if (saved.reach === 'rule' && correction) {
      const { rule } = saved
      correct(row, afterRule(correction, { category: rule.categoryId !== null, needWant: rule.needWant !== null, tags: rule.tags.length > 0 }))
    }

    const reach = reachOf(rows.rows, saved.rule, accountId)
    // A skip rule that catches every row already has its diagnosis in the close.
    if (reach === 'none' || (reach === 'every' && saved.reach === 'rule')) {
      setSlipNote({ row, reach, rule: `${matchTypeLabel(saved.rule.matchType)} ${saved.rule.matchText}` })
    }
    void ruleSaved(row)
  }

  const onRetry = () => void retry(onFocusHeading)

  /**
   * The import reads the file through the account's saved mapping, so the mapping on screen is
   * saved first: what the household previewed is exactly what is written, and the next export from
   * this bank arrives already mapped. No confirmation dialog — the button names what it will do.
   */
  async function handleImport() {
    setImportError(null)
    setImporting(true)
    try {
      try {
        await importApi.saveMapping(accountId, draft)
      } catch {
        setImportError('The mapping could not be saved, so nothing was imported. Try again.')
        return
      }
      const outcome = await importApi.confirm(preview.token, overridesFor(rows?.rows ?? [], corrections))
      // Counted after the import rather than taken from it, so rows left unfiled by an earlier
      // import of this account are in the figure too — they are in the list the memo opens.
      const queue = await transactionsApi.fetchAll({ accountId, uncategorized: true }).catch(() => null)
      // Failing that, this file's own rows for review: the classified ones are not waiting.
      setWaiting(queue?.length ?? tally.forReview)
      setResult(outcome)
      setSlipRow(null)
      onImported()
    } catch (error) {
      setImportError(importFailure(error))
    } finally {
      setImporting(false)
    }
  }

  // With nothing to show — the first reading failed, or the upload is gone — the failure is the
  // whole station. Otherwise it is a note over the last reading, which stays where it was.
  if (failure && !stale) {
    return (
      <>
        <p role="alert">{failure.message}</p>
        <div className="step-actions">
          {!failure.gone && (
            <button type="button" onClick={onRetry} disabled={rereading} aria-busy={rereading || undefined}>
              Try again
            </button>
          )}
          <button type="button" className={failure.gone ? undefined : 'secondary'} onClick={onStartOver}>
            Choose another file
          </button>
        </div>
      </>
    )
  }

  if (rows === null) {
    return <p aria-busy="true">Reading the whole file…</p>
  }

  // Once the file is written it is no longer held, so there is nothing left to write a rule against.
  const imported = result !== null

  const tryAgain = (
    <button type="button" className="linklike" onClick={onRetry} disabled={rereading} aria-busy={rereading || undefined}>
      Try again
    </button>
  )

  return (
    <>
      {stale && (
        <p className="note" data-signal="true" role="alert">
          {failure?.message} The rows and counts below are as the file read last time. {tryAgain}
        </p>
      )}

      <section className="reading" aria-label="Preview" ref={readingRef}>
        <p className="reading-head">
          {imported ? 'Every row, as it was read' : 'Every row, as it will be read'}
          <span className="reading-file">{fileName}</span>
          {/* The tally, said once where the reading starts: a long file's counts are otherwise
              hundreds of rows below, and a re-import should need no scrolling to trust. */}
          {!imported && (
            <span className="reading-count">
              {stale && 'As last read: '}
              {tally.byRule} categorized by a rule · {tally.byYou > 0 && `${tally.byYou} categorized by you · `}
              {tally.forReview} for review · {rows.skippedCount} skipped by a rule · {rows.duplicateCount} already
              imported
            </span>
          )}
        </p>

        {rows.rows.map((row, index) => {
          const filed = filedLine(row, corrections.get(index), {
            category: (id) => names.categories.find((category) => category.id === id)?.name,
            tag: (id) => names.tags.find((tag) => tag.id === id)?.name,
          })
          return (
            <Fragment key={index}>
              <div
                className="preview-entry"
                data-entry={index}
                tabIndex={-1}
                data-skipped={row.skippedReason !== null}
                data-duplicate={row.isDuplicate}
                data-strike={justStruck.has(index) ? 'draw' : undefined}
              >
                <div className="preview-line">
                  <ReadingLine row={row} />
                  {/* One question for every row — struck, duplicate and unreadable ones too: a struck
                      row is where an over-broad rule is noticed, and a row's description is what a
                      rule gets written from even when its date or amount would not read. */}
                  {!imported && (
                    <button
                      type="button"
                      className="preview-rule-open"
                      aria-expanded={slipRow === index}
                      // Every row carries the same words; the row's own description tells them apart.
                      aria-label={`What is this? ${row.description ?? 'this row'}`}
                      onClick={() => openSlip(index)}
                    >
                      What is this?
                    </button>
                  )}
                </div>

                {/* Real text, not an ARIA label: the reason is read by everybody, and it names the
                    rule that caught the row so an over-broad one is diagnosable at a glance. */}
                {row.skippedReason !== null && (
                  <SecondLineText line={{ marks: ['Skipped'], notes: [row.skippedReason] }} />
                )}
                {/* How a row going in will be filed, and the rule that decided it — in the strike
                    reason's register, real text for everybody. A row nobody has taught the app about
                    says so rather than staying bare: its Want is a guess, made in the open. */}
                {filed !== null && <SecondLineText line={filed} filed corrected={filed.corrected} />}
                {/* Not struck: the pen stroke means a rule caught the row, and no rule did. The row is
                    already in the ledger, and says so in the same register. */}
                {row.isDuplicate && <SecondLineText line={{ marks: ['Already imported'], notes: [] }} />}
                {row.error !== null && <p className="preview-problem">{row.error}</p>}
                {/* Said where the rule was written from, as well as over the reading: focus comes
                    back to this row, and on a long file the note above is far out of sight. */}
                {stale && rereadRow === index && (
                  <p className="preview-problem">
                    The rule is saved, but the file has not been read through it yet. {failure?.message} {tryAgain}
                  </p>
                )}
              </div>

              {!imported && slipRow === index && (
                <div className="preview-slip">
                  {names.error && (
                    <p className="field-error" role="alert">
                      {names.error}
                    </p>
                  )}
                  <RowSlip
                    row={row}
                    correction={corrections.get(index)}
                    accounts={accounts}
                    accountId={accountId}
                    categories={names.categories}
                    tags={names.tags}
                    onCreateCategory={names.createCategory}
                    onCreateTag={names.createTag}
                    onSaved={handleSlipSaved}
                    onCancel={() => setSlipRow(null)}
                  />
                </div>
              )}

              {!imported && slipNote?.row === index && <RuleReachNote note={slipNote} />}
            </Fragment>
          )
        })}
      </section>

      {result !== null ? (
        <ImportedClose
          result={result}
          waiting={waiting}
          accountId={accountId}
          accountName={accounts.find((a) => a.id === accountId)?.name ?? 'this account'}
          onStartOver={onStartOver}
        />
      ) : (
        <PreviewClose
          rows={rows}
          tally={tally}
          stale={stale}
          importing={importing}
          importError={importError}
          onImport={() => void handleImport()}
          onBack={onBack}
          onStartOver={onStartOver}
        />
      )}
    </>
  )
}

/**
 * How far a rule just written from a row reached, said in the slip's place. Silence after a rule
 * that matched nothing reads as a bug; a rule that matches every row is almost certainly too broad,
 * and it is named so it can be found and deleted.
 */
function RuleReachNote({ note }: { note: SlipNote }) {
  if (note.reach === 'none') {
    return (
      <p className="field-error preview-slip-note" role="status">
        Saved. Nothing in this file matches it.
      </p>
    )
  }
  return (
    <p className="note" data-signal="true" role="alert">
      Every row in this file matches <strong>{note.rule}</strong>. A rule that broad is almost certainly catching too
      much — if so, delete it on the <Link to="/import/rules">Import rules</Link> page.
    </p>
  )
}
