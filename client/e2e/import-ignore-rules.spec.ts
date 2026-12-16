import { test, expect, type Locator, type Page } from '@playwright/test'

/** One month's export with two rows the household never wants: an autopay and a transfer. */
const NOISY_CSV = [
  'Posted Date,Reference,Payee,Amount',
  '08/14/2026,4471,KROGER #442,-84.19',
  '08/15/2026,4472,AUTOPAY THANK YOU,312.00',
  '08/16/2026,4473,TRANSFER TO SAVINGS,-500.00',
  '08/17/2026,4474,SHELL OIL 5578,-41.02',
  "08/18/2026,4475,TRADER JOE'S #221,-63.40",
].join('\r\n')

async function logIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill('user1@household.local')
  await page.getByLabel('Password').fill('ChangeMe123!')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('link', { name: 'MoneyRight' })).toBeVisible()
}

async function addAccount(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Accounts' }).click()
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Type').selectOption('CreditCard')
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible()
}

/** A statement that is nothing but noise, for the state where one rule catches everything. */
const ALL_NOISE_CSV = [
  'Posted Date,Reference,Payee,Amount',
  '08/14/2026,4471,POINTS REDEMPTION,12.00',
  '08/15/2026,4472,POINTS ADJUSTMENT,-3.00',
].join('\r\n')

/** Upload the file, give the columns their roles, and carry on to station 3. */
async function previewCsv(page: Page, accountName: string, csv: string = NOISY_CSV) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Import' }).click()
  await expect(page.getByRole('heading', { name: 'Import', exact: true })).toBeVisible()
  await page.getByLabel('Account').selectOption({ label: accountName })
  await page
    .getByLabel('CSV file')
    .setInputFiles({ name: 'august.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
  await page.getByRole('button', { name: 'Read the file' }).click()

  await page.getByLabel('Role for column Posted Date').selectOption('date')
  await page.getByLabel('Role for column Payee').selectOption('description')
  await page.getByLabel('Role for column Amount').selectOption('amount')

  await page.getByRole('button', { name: 'Preview all rows' }).click()
  await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible()
}

/** The counts under the double rule: what the whole screen exists to make trustworthy. */
async function expectTally(page: Page, willImport: number, skipped: number) {
  const tally = page.locator('.exceptions')
  await expect(tally.locator('.exception', { hasText: 'For review' })).toContainText(String(willImport))
  await expect(tally.locator('.exception', { hasText: 'Skipped by a rule' })).toContainText(String(skipped))
}

function entry(page: Page, description: string) {
  return page.locator('.preview-entry', { hasText: description })
}

test('a rule written on the rules page strikes the matching row in the preview', async ({ page }) => {
  const accountName = `E2E Rules ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)

  // The rules page is reached from the Import page, not from the masthead.
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Import' }).click()
  await page.getByRole('link', { name: 'Import rules' }).click()
  await expect(page.getByRole('heading', { name: 'Import rules' })).toBeVisible()

  // The page holds both kinds of rule; ignore rules are written in the section that skips rows.
  const skip = page.getByRole('region', { name: 'Rules that skip a row' })
  await skip.getByLabel('Match').selectOption('Contains')
  await skip.getByLabel('These words').fill('AUTOPAY')
  await skip.getByLabel('For').selectOption({ label: accountName })
  await skip.getByRole('button', { name: 'Add rule' }).click()

  const ruleRow = page.getByRole('row').filter({ hasText: 'AUTOPAY' }).filter({ hasText: accountName })
  await expect(ruleRow).toBeVisible()

  // Same words, same kind of match, same scope is the same rule — refused at the field, not in a
  // dialog, and the form keeps what was typed.
  await skip.getByLabel('These words').fill('AUTOPAY')
  await skip.getByLabel('For').selectOption({ label: accountName })
  await skip.getByRole('button', { name: 'Add rule' }).click()
  await expect(skip.locator('.field-error')).toContainText('That rule is already written')
  await expect(page.getByRole('row').filter({ hasText: 'AUTOPAY' }).filter({ hasText: accountName })).toHaveCount(1)

  await previewCsv(page, accountName)

  // The matching row is struck, and says which rule caught it.
  const autopay = entry(page, 'AUTOPAY THANK YOU')
  await expect(autopay).toHaveAttribute('data-skipped', 'true')
  await expect(autopay).toContainText('Skipped · contains AUTOPAY')

  // Nothing else is touched.
  await expect(entry(page, 'KROGER #442')).toHaveAttribute('data-skipped', 'false')
  await expectTally(page, 4, 1)

  // A struck row still carries the one question, and its slip opens on the branch that caught it —
  // naming the rule, so an over-broad one is reachable from the very row it caught. There is still
  // no per-row un-skip: if the strike is wrong, the rule is wrong.
  await expect(autopay.getByRole('button', { name: 'What is this?' })).toHaveCount(1)
  await autopay.getByRole('button', { name: 'What is this?' }).click()
  const slip = page.locator('.row-slip')
  await expect(slip.getByLabel('Skip rows like this instead')).toBeChecked()
  await expect(slip.getByLabel('This row only')).toHaveCount(0)
  await expect(slip).toContainText('Skipped by the rule contains AUTOPAY')
  await expect(slip.getByRole('link', { name: 'Import rules' })).toBeVisible()
  // The answer's fields are disabled on the skip branch, not hidden, so the slip does not resize.
  await expect(slip.getByLabel('Need or want')).toBeDisabled()
  await expect(slip.getByRole('combobox', { name: 'Category' })).toBeDisabled()
  await slip.getByRole('button', { name: 'Cancel' }).click()
  await expect(slip).toHaveCount(0)
})

test('a rule written from a preview row strikes that row in place', async ({ page }) => {
  const accountName = `E2E From Row ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName)

  await expectTally(page, 5, 0)

  const transfer = entry(page, 'TRANSFER TO SAVINGS')
  await expect(transfer).toHaveAttribute('data-skipped', 'false')
  await transfer.getByRole('button', { name: 'What is this?' }).click()
  await page.getByLabel('Skip rows like this instead').check()

  // The rule is born from the row: its words are the description the row is showing, and its
  // scope is the account being imported.
  await expect(page.getByLabel('These words')).toHaveValue('TRANSFER TO SAVINGS')
  await expect(page.locator('.preview-slip').getByLabel('For')).toHaveValue(/\d+/)
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  // The payoff: the row strikes itself where it stands, with no navigation.
  await expect(transfer).toHaveAttribute('data-skipped', 'true')
  await expect(transfer).toContainText('Skipped · contains TRANSFER TO SAVINGS')
  await expectTally(page, 4, 1)

  // The inter-account transfer is dropped by a text rule, because this app has no Transfer entity.
  await expect(page.getByRole('link', { name: 'Import rules' }).first()).toBeVisible()
})

test('deleting a rule un-strikes the rows it was catching', async ({ page }) => {
  const accountName = `E2E Undo Rule ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName)

  const shell = entry(page, 'SHELL OIL 5578')
  await shell.getByRole('button', { name: 'What is this?' }).click()
  await page.getByLabel('Skip rows like this instead').check()
  await page.getByLabel('These words').fill('SHELL OIL')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(shell).toHaveAttribute('data-skipped', 'true')
  await expectTally(page, 4, 1)

  await page.getByRole('link', { name: 'Import rules' }).first().click()
  await expect(page.getByRole('heading', { name: 'Import rules' })).toBeVisible()

  const ruleRow = page.getByRole('row').filter({ hasText: 'SHELL OIL' }).filter({ hasText: accountName })
  await ruleRow.getByRole('button', { name: 'Delete' }).click()
  // A confirmation printed in the page, never a browser dialog.
  await page.getByRole('button', { name: 'Delete rule' }).click()
  await expect(ruleRow).toHaveCount(0)

  // Returning to station 3 re-reads the file, so the row comes back.
  await previewCsv(page, accountName)
  await expect(entry(page, 'SHELL OIL 5578')).toHaveAttribute('data-skipped', 'false')
  await expectTally(page, 5, 0)
})

test('a rule that catches every row says so, and an empty rule is refused at the field', async ({ page }) => {
  const accountName = `E2E Too Broad ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName, ALL_NOISE_CSV)

  await entry(page, 'POINTS REDEMPTION').getByRole('button', { name: 'What is this?' }).click()
  await page.getByLabel('Skip rows like this instead').check()

  // Whitespace alone is not a rule, and the refusal is named beside the field it belongs to.
  await page.getByLabel('These words').fill('   ')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.field-error')).toContainText('Type the words the rule should look for')

  // One word both rows carry, so the rule catches the whole file.
  await page.getByLabel('These words').fill('POINTS')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await expectTally(page, 0, 2)
  // Nothing left to import is named as the diagnosis it is, and the over-broad rule is quoted.
  const warning = page.getByRole('alert').filter({ hasText: 'Nothing is left to import' })
  await expect(warning).toContainText('contains POINTS')
})

test('a row that cannot be read keeps its description and can still seed a rule', async ({ page }) => {
  const accountName = `E2E Unreadable ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)

  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Import' }).click()
  await page.getByLabel('Account').selectOption({ label: accountName })
  await page
    .getByLabel('CSV file')
    .setInputFiles({ name: 'august.csv', mimeType: 'text/csv', buffer: Buffer.from(NOISY_CSV, 'utf-8') })
  await page.getByRole('button', { name: 'Read the file' }).click()

  await page.getByLabel('Role for column Posted Date').selectOption('date')
  await page.getByLabel('Role for column Payee').selectOption('description')
  await page.getByLabel('Role for column Amount').selectOption('amount')

  // Tell the app the dates are written the other way round, so no row's date parses.
  await page.getByRole('button', { name: 'Change' }).click()
  await page.getByLabel('Date format').selectOption('yyyy-MM-dd')
  await page.getByRole('button', { name: 'Preview all rows' }).click()
  await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible()

  // Unreadable rows are named in the margin rather than given a count of their own.
  await expect(page.getByText('could not be read, so nothing can be imported yet')).toBeVisible()
  await expectTally(page, 0, 0)

  // The row still prints what it does know, and is still the place a rule gets written from —
  // a description the app can read perfectly well is exactly what a rule matches on.
  const autopay = entry(page, 'AUTOPAY THANK YOU')
  await expect(autopay).toContainText('is not a date')
  await autopay.getByRole('button', { name: 'What is this?' }).click()
  // There is nothing to classify on a row that will not read, so there is no one-off to make — but
  // both rule branches stay reachable, the rule preselected.
  await expect(page.getByLabel('This row only')).toHaveCount(0)
  await expect(page.getByLabel('Every row where the description')).toBeChecked()
  await page.getByLabel('Skip rows like this instead').check()
  await expect(page.getByLabel('These words')).toHaveValue('AUTOPAY THANK YOU')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  // Struck, and the parse error is gone: the row is leaving either way, and two reasons would
  // read as two problems.
  await expect(autopay).toHaveAttribute('data-skipped', 'true')
  await expect(autopay).toContainText('Skipped · contains AUTOPAY THANK YOU')
  await expect(autopay).not.toContainText('is not a date')
  await expectTally(page, 0, 1)
})

// --- "What is this?" — one slip, three outcomes (ticket 15) -----------------------------------------

/** Two trips to one grocer, so a rule written from one row has the rest of the file to reach. */
const GROCER_CSV = [
  'Posted Date,Reference,Payee,Amount',
  '08/14/2026,7701,KROGER #442,-84.19',
  '08/15/2026,7702,SHELL OIL 5578,-41.02',
  '08/16/2026,7703,KROGER #118,-22.50',
  "08/17/2026,7704,TRADER JOE'S #221,-63.40",
].join('\r\n')

/** Write a category into the slip's combobox, creating it on the spot when it is new. */
async function writeCategory(slip: Locator, name: string) {
  const category = slip.getByRole('combobox', { name: 'Category' })
  await category.fill(name)
  await category.press('Enter')
  await expect(category).toHaveValue(name)
}

function filed(page: Page, description: string) {
  return entry(page, description).locator('.preview-filed')
}

test('this row only corrects one row in place, and reads nothing else', async ({ page }) => {
  const stamp = Date.now()
  const accountName = `E2E One Off ${stamp}`
  const party = `E2E Party ${stamp}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName, GROCER_CSV)
  await expect(filed(page, 'KROGER #442')).toHaveText('No category · Want · for review')

  // A one-off reads nothing: the file is not sent back through the server for it.
  let rereads = 0
  page.on('request', (request) => {
    if (request.url().match(/\/api\/import\/previews\/[^/]+\/rows$/)) rereads += 1
  })

  await entry(page, 'KROGER #442').getByRole('button', { name: 'What is this?' }).click()
  const slip = page.locator('.row-slip')
  // The rule is the answer that reaches furthest, so it is preselected.
  await expect(slip.getByLabel('Every row where the description')).toBeChecked()
  await slip.getByLabel('This row only').check()
  // The match clause stays on screen, disabled, so the slip does not resize.
  await expect(slip.getByLabel('These words')).toBeDisabled()
  await writeCategory(slip, party)
  await slip.getByLabel('Need or want').selectOption('Need')
  await slip.getByRole('button', { name: 'Save', exact: true }).click()

  // The row re-reads with the household's own mark, in their ink; its neighbour is untouched.
  await expect(slip).toHaveCount(0)
  await expect(filed(page, 'KROGER #442')).toHaveText(`${party} · Need · your correction`)
  await expect(entry(page, 'KROGER #442').locator('.preview-corrected')).toHaveText('· your correction')
  await expect(filed(page, 'KROGER #118')).toHaveText('No category · Want · for review')
  await expect(entry(page, 'KROGER #442')).toBeFocused()

  // The counts take the correction in: one row filed by hand, one fewer for review.
  const tally = page.locator('.exceptions')
  await expect(tally.locator('.exception', { hasText: 'Categorized by you' })).toContainText('1')
  await expectTally(page, 3, 0)
  await expect(page.locator('.reading-count')).toHaveText(
    '0 categorized by a rule · 1 categorized by you · 3 for review · 0 skipped by a rule · 0 already imported',
  )
  expect(rereads).toBe(0)
})

test('every row where… writes a rule from the row, and the rest of the file reclassifies', async ({ page }) => {
  const stamp = Date.now()
  const accountName = `E2E Rule From Row ${stamp}`
  const groceries = `E2E Row Groceries ${stamp}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName, GROCER_CSV)

  // First a one-off on this very row, judging it a Need — then a rule from the same row.
  await entry(page, 'KROGER #442').getByRole('button', { name: 'What is this?' }).click()
  let slip = page.locator('.row-slip')
  await slip.getByLabel('This row only').check()
  await slip.getByLabel('Need or want').selectOption('Need')
  await slip.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(filed(page, 'KROGER #442')).toHaveText('No category · Need · for review · your correction')

  await entry(page, 'KROGER #442').getByRole('button', { name: 'What is this?' }).click()
  slip = page.locator('.row-slip')
  await expect(slip.getByLabel('Every row where the description')).toBeChecked()
  // Prefilled from the row: its description as the preview prints it, scoped to this account, and
  // what the row is now — the household's Need, but never the import's guessed Want.
  await expect(slip.getByLabel('These words')).toHaveValue('KROGER #442')
  await expect(slip.getByLabel('For')).not.toHaveValue('')
  await expect(slip.getByLabel('Need or want')).toHaveValue('Need')

  // A rule that sets nothing cannot be saved, and the reason is printed, not hovered.
  await slip.getByLabel('Need or want').selectOption('')
  await expect(slip.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await expect(slip.locator('.rule-reason')).toHaveText('Set a category, Need or Want, or a tag to save this rule')

  await slip.getByLabel('These words').fill('KROGER')
  await writeCategory(slip, groceries)
  await slip.getByRole('button', { name: 'Save', exact: true }).click()

  // The whole file re-reads: both Kroger rows are filed by the new rule, in place. On the row it
  // was written from, the rule took the category; the household's Need — a field the rule left
  // alone — keeps their mark.
  await expect(filed(page, 'KROGER #118')).toHaveText(`${groceries} · Want · contains KROGER`)
  await expect(filed(page, 'KROGER #442')).toHaveText(`${groceries} · Need · contains KROGER · your correction`)
  await expect(filed(page, 'SHELL OIL 5578')).toHaveText('No category · Want · for review')
  const tally = page.locator('.exceptions')
  await expect(tally.locator('.exception', { hasText: 'Categorized by a rule' })).toContainText('2')
  await expectTally(page, 2, 0)

  // The same rule again, from the other row: refused at the words, and the slip stays open.
  await entry(page, 'KROGER #118').getByRole('button', { name: 'What is this?' }).click()
  slip = page.locator('.row-slip')
  await slip.getByLabel('These words').fill('KROGER')
  await expect(slip.getByRole('combobox', { name: 'Category' })).toHaveValue(groceries)
  await slip.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(slip.getByLabel('These words')).toHaveAttribute('aria-invalid', 'true')
  await expect(slip.locator('.field-error')).toHaveText(
    'That rule is already written — same words, same kind of match, same accounts.',
  )

  // A rule that reaches nothing in this file is saved, and says so where the slip was.
  await slip.getByLabel('These words').fill('NO SUCH PAYEE')
  await slip.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(slip).toHaveCount(0)
  await expect(page.locator('.preview-slip-note')).toHaveText('Saved. Nothing in this file matches it.')
  await expectTally(page, 2, 0)
})

test('a rule from a row that matches every row is named as too broad', async ({ page }) => {
  const stamp = Date.now()
  const accountName = `E2E Broad Assign ${stamp}`
  const rewards = `E2E Rewards ${stamp}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName, ALL_NOISE_CSV)

  await entry(page, 'POINTS REDEMPTION').getByRole('button', { name: 'What is this?' }).click()
  const slip = page.locator('.row-slip')
  await slip.getByLabel('These words').fill('POINTS')
  await writeCategory(slip, rewards)
  await slip.getByRole('button', { name: 'Save', exact: true }).click()

  const warning = page.getByRole('alert').filter({ hasText: 'Every row in this file matches' })
  await expect(warning).toContainText('contains POINTS')
  await expect(filed(page, 'POINTS ADJUSTMENT')).toHaveText(`${rewards} · Want · contains POINTS`)
})

test('skip rows like this instead strikes the row and every row like it', async ({ page }) => {
  const accountName = `E2E Skip Branch ${Date.now()}`

  await logIn(page)
  await addAccount(page, accountName)
  await previewCsv(page, accountName, GROCER_CSV)

  await entry(page, 'KROGER #118').getByRole('button', { name: 'What is this?' }).click()
  const slip = page.locator('.row-slip')
  await slip.getByLabel('Skip rows like this instead').check()
  await expect(slip.getByLabel('Need or want')).toBeDisabled()
  await slip.getByLabel('These words').fill('KROGER')
  await slip.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(entry(page, 'KROGER #118')).toHaveAttribute('data-skipped', 'true')
  await expect(entry(page, 'KROGER #118')).toHaveAttribute('data-strike', 'draw')
  await expect(entry(page, 'KROGER #442')).toHaveAttribute('data-skipped', 'true')
  await expect(entry(page, 'KROGER #442')).toContainText('Skipped · contains KROGER')
  await expectTally(page, 2, 2)
})
