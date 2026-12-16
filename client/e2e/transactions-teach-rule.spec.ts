import { test, expect, type Page } from '@playwright/test'

/**
 * A month of one grocer under three store numbers, and a payee nobody will teach the app about.
 * Four Trader Joe's rows, so a rule written from one of them has a backlog to clear.
 */
const CARD_CSV = [
  'Posted Date,Reference,Payee,Amount',
  "08/14/2026,6601,TRADER JOE'S #221,-63.40",
  "08/16/2026,6602,TRADER JOE'S #118,-41.10",
  "08/21/2026,6603,TRADER JOE'S #221,-22.95",
  "08/23/2026,6604,TRADER JOE'S #305,-18.20",
  '08/24/2026,6605,KROGER #442,-84.19',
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

async function addCategory(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Categories' }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  await page.getByLabel('Name').fill(name)
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible()
}

/** Import the month into the account with no rules in force: every row lands in the review queue. */
async function importCard(page: Page, accountName: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Import' }).click()
  await expect(page.getByRole('heading', { name: 'Import', exact: true })).toBeVisible()
  await page.getByLabel('Account').selectOption({ label: accountName })
  await page
    .getByLabel('CSV file')
    .setInputFiles({ name: 'august.csv', mimeType: 'text/csv', buffer: Buffer.from(CARD_CSV, 'utf-8') })
  await page.getByRole('button', { name: 'Read the file' }).click()
  await page.getByLabel('Role for column Posted Date').selectOption('date')
  await page.getByLabel('Role for column Payee').selectOption('description')
  await page.getByLabel('Role for column Amount').selectOption('amount')
  await page.getByRole('button', { name: 'Preview all rows' }).click()
  await page.getByRole('button', { name: 'Import 5 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('Imported 5 · skipped 0 by a rule · skipped 0 as duplicates')
}

/** The ledger line for an entry, not the slip or note written beneath it. */
function entryRow(page: Page, description: string) {
  return page
    .locator('tbody tr:not(.correction)')
    .filter({ has: page.getByLabel(`Category for ${description}`, { exact: true }) })
}

function slip(page: Page) {
  return page.getByRole('row').filter({ has: page.getByRole('heading', { name: 'Correcting this entry' }) })
}

function entriesShown(page: Page) {
  return page.locator('tfoot')
}

test('a correction taught as a rule clears the backlog it would have caught, by the count it stated', async ({ page }) => {
  await logIn(page)
  const stamp = Date.now()
  const accountName = `E2E Teach ${stamp}`
  const groceries = `E2E Groceries ${stamp}`
  const dining = `E2E Dining ${stamp}`
  await addAccount(page, accountName)
  await addCategory(page, groceries)
  await addCategory(page, dining)
  await importCard(page, accountName)

  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Transactions' }).click()
  await page.getByLabel('Filter by account').selectOption({ label: accountName })
  await page.getByLabel('Filter by category').selectOption('none')
  await expect(entriesShown(page)).toContainText('5 entries shown')

  // One Trader Joe's row someone has already filed — as Dining, on purpose. It will match the rule
  // and be left alone.
  const filed = entryRow(page, "TRADER JOE'S #305")
  await filed.getByLabel("Category for TRADER JOE'S #305").selectOption({ label: dining })
  await expect(entriesShown(page)).toContainText('4 entries shown')

  // The correction: Groceries and a Need, and — deliberately — every row like it.
  await entryRow(page, "TRADER JOE'S #118").getByRole('button', { name: 'Correct' }).click()
  const correcting = slip(page)
  await expect(correcting.getByRole('radio', { name: 'This transaction only' })).toBeChecked()
  await expect(correcting.getByRole('radio', { name: /skip/i })).toHaveCount(0)
  await expect(correcting.getByLabel('These words')).toHaveValue("TRADER JOE'S #118")
  await correcting.getByLabel('Category').selectOption({ label: groceries })
  await correcting.getByLabel('Need/Want').selectOption('Need')
  await correcting.getByRole('radio', { name: 'Every row where the description' }).check()
  await correcting.getByLabel('These words').fill("TRADER JOE'S")
  await correcting.getByRole('button', { name: 'Save correction' }).click()
  await expect(slip(page)).toHaveCount(0)

  // The note says what the rule does — on future imports — and then counts, before anything moves.
  const note = page.locator('.rule-note')
  await expect(note).toContainText(
    `Saved. Rows on ${accountName} where the description contains TRADER JOE'S will be filed as ${groceries} · Need on future imports.`,
  )
  await expect(note).toContainText(
    '4 transactions already imported match this rule. 2 of them would change; 2 you have already filed are left alone.',
  )
  // The corrected entry keeps its line under the review-queue filter while its note is open.
  await expect(entryRow(page, "TRADER JOE'S #118")).toBeVisible()
  await expect(entriesShown(page)).toContainText('4 entries shown')

  // An unanswered offer is the only way this rule will reach the ledger, so a filter change keeps it.
  await page.getByLabel('Filter by category').selectOption('')
  await expect(note).toContainText('2 of them would change')
  await page.getByLabel('Filter by category').selectOption('none')
  await expect(note).toContainText('2 of them would change')
  await expect(entriesShown(page)).toContainText('4 entries shown')

  const fix = note.getByRole('button', { name: /^Fix those \d+$/ })
  const stated = Number((await fix.textContent())!.replace('Fix those ', ''))
  expect(stated).toBe(2)
  await fix.click()

  // The queue shrinks by exactly the stated count, and the note re-prints as the result.
  await expect(note).toHaveText(`2 transactions filed as ${groceries} · Need.`)
  await expect(entriesShown(page)).toContainText(`${4 - stated} entries shown`)
  await expect(entryRow(page, "TRADER JOE'S #221")).toHaveCount(0)

  // Read fresh, the queue holds only the payee nobody taught the app about — and the row someone
  // filed as Dining kept its category.
  await page.reload()
  await page.getByLabel('Filter by account').selectOption({ label: accountName })
  await page.getByLabel('Filter by category').selectOption('none')
  await expect(entriesShown(page)).toContainText('1 entry shown')
  await expect(entryRow(page, 'KROGER #442')).toBeVisible()
  await page.getByLabel('Filter by category').selectOption('')
  await expect(entryRow(page, "TRADER JOE'S #305").getByLabel("Category for TRADER JOE'S #305").locator('option:checked')).toHaveText(dining)
  await expect(entryRow(page, "TRADER JOE'S #221").first().getByLabel("Need or Want for TRADER JOE'S #221")).toHaveValue('Need')

  // The same rule again is refused at its words, with the slip still open.
  await entryRow(page, 'KROGER #442').getByRole('button', { name: 'Correct' }).click()
  const again = slip(page)
  await again.getByLabel('Category').selectOption({ label: groceries })
  await again.getByRole('radio', { name: 'Every row where the description' }).check()
  await again.getByLabel('These words').fill("trader joe's")
  await again.getByRole('button', { name: 'Save correction' }).click()
  await expect(again.getByText('That rule is already written')).toBeVisible()

  // This transaction only is exactly what it always was: the entry is corrected, and no note prints.
  await again.getByRole('radio', { name: 'This transaction only' }).check()
  await again.getByRole('button', { name: 'Save correction' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expect(page.locator('.rule-note')).toHaveCount(0)
  await expect(entryRow(page, 'KROGER #442').getByLabel('Category for KROGER #442').locator('option:checked')).toHaveText(groceries)
})

test('a rule whose every match is already filed offers nothing to change', async ({ page }) => {
  await logIn(page)
  const stamp = Date.now()
  const accountName = `E2E Teach Filed ${stamp}`
  const groceries = `E2E Groceries ${stamp}`
  await addAccount(page, accountName)
  await addCategory(page, groceries)
  await importCard(page, accountName)

  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Transactions' }).click()
  await page.getByLabel('Filter by account').selectOption({ label: accountName })
  await expect(entriesShown(page)).toContainText('5 entries shown')

  await entryRow(page, 'KROGER #442').getByRole('button', { name: 'Correct' }).click()
  const correcting = slip(page)
  await correcting.getByLabel('Category').selectOption({ label: groceries })
  await correcting.getByRole('radio', { name: 'Every row where the description' }).check()
  await correcting.getByRole('button', { name: 'Save correction' }).click()

  // The only match is the entry just corrected: filed already, so there is no offer to make.
  const note = page.locator('.rule-note')
  await expect(note).toContainText('on future imports.')
  await expect(note).toContainText('1 match, already filed. Nothing to change.')
  await expect(note.getByRole('button')).toHaveCount(0)
})
