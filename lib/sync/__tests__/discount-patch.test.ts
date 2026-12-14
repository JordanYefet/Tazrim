import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

/*
 * Discount answers a date range without transactions with an Error ("לא מצאנו תנועות…")
 * instead of an empty list, and the library failed the whole sync on it: an idle account
 * could never sync from its default start. patches/israeli-bank-scrapers+*.patch retries
 * from a year back and, if that is empty too, syncs the account with no rows. These run the
 * patched scraper against a fake bank page, so an upgrade that drops the patch fails here.
 * All numbers are made up.
 */
const require = createRequire(import.meta.url)
const DiscountScraper = require('israeli-bank-scrapers/lib/scrapers/discount.js').default

const NO_TXNS = { Error: { MsgText: 'לא מצאנו תנועות שמתאימות לנתונים שבחרת. אפשר לשנות את הנתונים ולחפש מחדש' } }
const entry = (date: string, amount: number) => ({
  OperationNumber: Number(date),
  OperationDate: date,
  ValueDate: date,
  OperationAmount: amount,
  OperationDescriptionToDisplay: 'תנועה לדוגמה',
})
const block = (entries: ReturnType<typeof entry>[], balance = 1234.5) => ({
  CurrentAccountLastTransactions: { OperationEntry: entries, CurrentAccountInfo: { AccountBalance: balance } },
})

/** A scraper whose page answers each request through `answer(fromDate)` and records the dates asked */
function scraper(answer: (from: string) => unknown, startDate: Date) {
  const asked: string[] = []
  const page = {
    evaluate: async (_fn: unknown, url: string) => {
      if (url.endsWith('/userAccountsData')) {
        return [JSON.stringify({ UserAccountsData: { UserAccounts: [{ NewAccountInfo: { AccountID: '0000000' } }] } }), 200]
      }
      const from = new URL(url).searchParams.get('FromDate')!
      asked.push(from)
      return [JSON.stringify(answer(from)), 200]
    },
  }
  const s = new DiscountScraper({ companyId: 'discount', startDate })
  s.page = page
  return { run: () => s.fetchData(), asked }
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`

describe('the Discount idle-account patch', () => {
  it('retries an empty range from a year back and keeps only the rows from the asked start, with the balance', async () => {
    const start = daysAgo(7)
    const old = ymd(daysAgo(60))
    const recent = ymd(daysAgo(2))
    const { run, asked } = scraper(from => (from === ymd(start) ? NO_TXNS : block([entry(old, -50), entry(recent, -20)])), start)
    const res = await run()
    expect(res.success).toBe(true)
    expect(asked).toHaveLength(2)
    expect(asked[1] < asked[0]).toBe(true)
    expect(res.accounts[0].balance).toBe(1234.5)
    expect(res.accounts[0].txns.map((t: { chargedAmount: number }) => t.chargedAmount)).toEqual([-20])
  })

  it('syncs the account with no rows when a year back is empty too', async () => {
    const { run } = scraper(() => NO_TXNS, daysAgo(7))
    const res = await run()
    expect(res.success).toBe(true)
    expect(res.accounts).toEqual([{ accountNumber: '0000000', txns: [] }])
  })

  it('still fails on any other error', async () => {
    const { run } = scraper(() => ({ Error: { MsgText: 'שגיאה אחרת' } }), daysAgo(7))
    const res = await run()
    expect(res).toMatchObject({ success: false, errorMessage: 'שגיאה אחרת' })
  })

  it('leaves a range with transactions alone: one request', async () => {
    const start = daysAgo(7)
    const { run, asked } = scraper(() => block([entry(ymd(daysAgo(1)), -10)]), start)
    const res = await run()
    expect(res.success).toBe(true)
    expect(asked).toEqual([ymd(start)])
  })
})
