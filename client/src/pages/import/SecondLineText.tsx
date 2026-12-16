import { Fragment } from 'react'
import type { SecondLine } from '../../api/import'

/**
 * A row's second line: the marks in tracked caps, then the notes as written, then — for a row the
 * household corrected — their own mark in the cash book's correction ink. Each part after the first
 * carries its separator, glued with a non-breaking space, so a wrapped line never ends on a dangling
 * "·" with its reason orphaned below.
 */
export function SecondLineText({
  line,
  filed = false,
  corrected = false,
}: {
  line: SecondLine
  filed?: boolean
  corrected?: boolean
}) {
  const parts = [
    ...line.marks.map((text) => ({ text, className: undefined as string | undefined })),
    ...line.notes.map((text) => ({ text, className: 'preview-note' })),
    ...(corrected ? [{ text: 'your correction', className: 'preview-note preview-corrected' }] : []),
  ]
  return (
    <p className={filed ? 'preview-skip preview-filed' : 'preview-skip'}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ' '}
          <span className={part.className}>{index > 0 ? `· ${part.text}` : part.text}</span>
        </Fragment>
      ))}
    </p>
  )
}
