// Tools over a real (made-up) database: the tool numbers must equal the pages' own functions.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import type { ParsedBankTransaction, ParsedCCTransaction } from '@/lib/parsers/types'
import type { YearSummary } from '@/lib/db/summary'
import type { AskRows } from '../types'

let db: TestDb
let rowsMod: typeof import('../rows')
let totals: typeof import('../totals')
let tools: typeof import('../tools-totals')
let catalog: typeof import('../catalog')
let summary: YearSummary

const bt = (month: number, day: number, over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, month - 1, day),
  originalDescription: 'RENTCO',
  description: 'RENTCO',
  debit: 0,
  credit: 0,
  balance: 1000,
  note: 'private note',
  sourceFile: 'bank-test.xls',
  ...over,
})
const cc = (billMonth: number, over: Partial<ParsedCCTransaction> = {}): ParsedCCTransaction => ({
  transactionDate: new Date(2030, billMonth - 2, 5),
  billingDate: new Date(2030, billMonth - 1, 2),
  originalMerchantName: 'SHOPCO',
  merchantName: 'SHOPCO',
  category: 'Shopping',
  chargedAmount: 300,
  originalAmount: 300,
  originalCurrency: 'ILS',
  cardLastFour: '1234',
  transactionType: 'regular',
  notes: '',
  cardProvider: 'MAX',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES ('acct_bank2','BANK','leumi','Second bank',1900000000000);
INSERT INTO "Account" ("id","kind","provider","displayName","cardLastFour","createdAt") VALUES ('acct_c4321','CREDIT_CARD','max','MAX 4321','4321',1900000000002);
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt","archived") VALUES ('acct_old','BANK','leumi','Old bank',1900000000001,1);
`)
  usePrismaOn(db)
  const bank = await import('@/lib/db/bank')
  const cards = await import('@/lib/db/cards')
  await bank.upsertBankTransactions(
    [
      bt(1, 1, { originalDescription: 'SALARYCO', description: 'SALARYCO', credit: 9000.55 }),
      bt(1, 9, { debit: 4000.1 }),
      bt(1, 10, { originalDescription: 'מקס איט פיננסים', description: 'מקס איט פיננסים', debit: 300 }),
      bt(2, 9, { debit: 4000.1, description: 'RENTCO FEB' }),
      bt(2, 12, { description: 'IGNOREDCO', originalDescription: 'IGNOREDCO', debit: 77 }),
      bt(2, 14, { description: 'MOVEDCO', originalDescription: 'MOVEDCO', debit: 55 }),
      bt(3, 3, { description: 'TOYCO', originalDescription: 'TOYCO', debit: 0.01 }),
      bt(3, 4, { description: 'TOYCO2', originalDescription: 'TOYCO2', debit: 0.02 }),
    ],
    'acct_leumi'
  )
  await bank.upsertBankTransactions([bt(2, 3, { description: 'OTHERJOB', originalDescription: 'OTHERJOB', credit: 2000 })], 'acct_bank2')
  await bank.upsertBankTransactions([bt(2, 5, { description: 'OLDCO', originalDescription: 'OLDCO', debit: 999 })], 'acct_old')
  await cards.upsertCCTransactions(
    [
      cc(2, { chargedAmount: 300.25 }),
      // purchased in March, billed in April
      cc(4, { merchantName: 'LATECO', originalMerchantName: 'LATECO', transactionDate: new Date(2030, 2, 20), chargedAmount: 120 }),
      cc(2, { merchantName: 'HIDDENCO', originalMerchantName: 'HIDDENCO', chargedAmount: 55 }),
      cc(3, { merchantName: 'REFUNDCO', originalMerchantName: 'REFUNDCO', chargedAmount: -20 }),
    ],
    'card.xlsx',
    'acct_max'
  )
  db.exec(`
UPDATE "BankTransaction" SET "ignored"=1 WHERE "description"='IGNOREDCO';
UPDATE "BankTransaction" SET "transfer"=1 WHERE "description"='MOVEDCO';
UPDATE "CreditCardTransaction" SET "ignored"=1 WHERE "merchantName"='HIDDENCO';
`)
  rowsMod = await import('../rows')
  totals = await import('../totals')
  tools = await import('../tools-totals')
  catalog = await import('../catalog')
  summary = await (await import('@/lib/db/summary')).getYearSummary(2030)
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('monthTotals match the app', () => {
  let rows: AskRows
  beforeAll(async () => {
    rows = await rowsMod.loadRows({ from: '2030-01', to: '2030-12' })
  })

  it('bank and cards equal getYearSummary for every month, to the agora', () => {
    for (let m = 1; m <= 12; m++) {
      const key = `2030-${String(m).padStart(2, '0')}`
      const b = totals.monthTotals(rows, 'bank', key)
      expect(b.income).toBe(Math.round(summary.bank[m].income * 100))
      expect(b.expense).toBe(Math.round(summary.bank[m].expense * 100))
      expect(totals.monthTotals(rows, 'cards', key).expense).toBe(Math.round(summary.cards[m] * 100))
    }
  })

  it('leaves out ignored rows, transfers and archived accounts; cards count in the billing month', () => {
    expect(rows.bank.some(r => ['IGNOREDCO', 'MOVEDCO', 'OLDCO'].includes(r.description))).toBe(false)
    expect(rows.cards.some(c => c.description === 'HIDDENCO')).toBe(false)
    expect(totals.monthTotals(rows, 'cards', '2030-03').expense).toBe(-2000)
    expect(totals.monthTotals(rows, 'cards', '2030-04').expense).toBe(12000)
  })

  it('classifies card payments and bounds the data dates', () => {
    expect(rows.bank.filter(r => r.isCardPayment)).toHaveLength(1)
    expect(rows.earliestDataDate).toBe('2030-01-01')
  })

  it('loadRows reports the latest card billing date', async () => {
    const wide = await rowsMod.loadRows({ from: '2030-01', to: '2031-12' })
    expect(wide.latestCardBillingDate).toBe(wide.cards.map(c => c.billingDate).sort().at(-1))
    expect(wide.latestCardBillingDate).not.toBeNull()
  })

  it('loadRows limits the rows to the range', async () => {
    const feb = await rowsMod.loadRows({ from: '2030-02', to: '2030-02' })
    expect(new Set(feb.bank.map(r => r.date.slice(0, 7)))).toEqual(new Set(['2030-02']))
    expect(feb.cards.every(c => c.billingDate.startsWith('2030-02'))).toBe(true)
    expect(feb.earliestDataDate).toBe('2030-01-01')
  })
})

describe('tools', () => {
  it('monthly_totals returns shekels that add up, and zeros with a note for empty months', async () => {
    const res = await tools.monthlyTotalsTool({ from: '2030-02', to: '2030-03', scope: 'bank' })
    expect(res.months.map(m => m.month)).toEqual(['2030-02', '2030-03'])
    expect(res.months[1].expense).toBe(0.03)
    expect(res.total.expense).toBe(res.months.reduce((a, m) => a + m.expense, 0))
    const future = await tools.monthlyTotalsTool({ from: '2035-01', to: '2035-02', scope: 'all' })
    expect(future.total).toEqual({ income: 0, expense: 0, net: 0 })
    expect(future.notes.some(n => n.startsWith('No data after'))).toBe(true)
    expect(JSON.parse(JSON.stringify(res))).toEqual(res)
  })

  it('rejects bad input with AskInputError', async () => {
    const { AskInputError } = await import('../types')
    await expect(tools.monthlyTotalsTool({ from: '2030-13', to: '2030-12', scope: 'all' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.monthlyTotalsTool({ from: '2030-05', to: '2030-04', scope: 'all' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.monthlyTotalsTool({ from: '2027-01', to: '2030-01', scope: 'all' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.monthlyTotalsTool({ from: '2030-01', to: '2030-02', scope: 'nope' as never })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.spendingByCategoryTool({ from: '2030-01', to: '2030-02', scope: 'all', compare_from: '2029-01' })).rejects.toBeInstanceOf(AskInputError)
  })

  it('spending_by_category adds up to the total, compares periods, and handles cards income', async () => {
    const res = await tools.spendingByCategoryTool({ from: '2030-01', to: '2030-02', scope: 'all', compare_from: '2030-03', compare_to: '2030-03' })
    const sum = Math.round(res.categories.reduce((a, c) => a + c.amount * 100, 0))
    expect(sum).toBe(Math.round(res.total * 100))
    expect(res.compareTotal).toBeDefined()
    expect(res.categories.every(c => c.compareAmount !== undefined && c.delta !== undefined)).toBe(true)
    const income = await tools.spendingByCategoryTool({ from: '2030-01', to: '2030-02', scope: 'cards', kind: 'income' })
    expect(income.categories).toEqual([])
    expect(income.notes.some(n => n.includes('no income'))).toBe(true)
  })

  it("spending_by_category's averages equal the overview's yearly average, whatever month is asked", async () => {
    const { finishedMonths } = await import('@/lib/insights/month-progress')
    const { monthlyAverage } = await import('@/lib/insights/account-overview')
    const now = new Date('2030-04-15T09:00:00Z')
    // As app/page.tsx computes it
    const app = monthlyAverage(Object.fromEntries(Object.entries(finishedMonths(2030, summary.bank, now)).map(([m, v]) => [m, v.expense])))
    const jan = await tools.spendingByCategoryTool({ from: '2030-01', to: '2030-01', scope: 'bank' }, { now })
    expect(jan.averagePeriod).toEqual({ year: 2030, months: 3 })
    expect(jan.totalMonthlyAverage).toBe(Math.round(app * 100) / 100)
    expect(jan.categories.every(c => typeof c.monthlyAverage === 'number')).toBe(true)
    const feb = await tools.spendingByCategoryTool({ from: '2030-02', to: '2030-02', scope: 'bank', compare_from: '2030-01', compare_to: '2030-01' }, { now })
    expect(feb.totalMonthlyAverage).toBe(jan.totalMonthlyAverage)
    for (const c of jan.categories) expect(feb.categories.find(x => x.name === c.name)?.monthlyAverage).toBe(c.monthlyAverage)
    expect(JSON.parse(JSON.stringify(feb))).toEqual(feb)
  })

  it('spending_by_category gives no average (null, with a note) for a year without a finished month', async () => {
    const res = await tools.spendingByCategoryTool({ from: '2030-01', to: '2030-01', scope: 'bank' }, { now: new Date('2030-01-20T09:00:00Z') })
    expect(res.averagePeriod).toEqual({ year: 2030, months: 0 })
    expect(res.totalMonthlyAverage).toBeNull()
    expect(res.categories.length).toBeGreaterThan(0)
    expect(res.categories.every(c => c.monthlyAverage === null)).toBe(true)
    expect(res.notes).toContain('2030 has no finished month with data, so there is no monthly average')
  })

  it('compare_periods adds up over the real database, handles empty periods and bad input', async () => {
    const { AskInputError } = await import('../types')
    const res = await tools.comparePeriodsTool({ a_from: '2030-01', a_to: '2030-01', b_from: '2030-02', b_to: '2030-03', scope: 'all' })
    expect(Math.round(res.delta * 100)).toBe(Math.round(res.b.total * 100) - Math.round(res.a.total * 100))
    expect(res.categories.reduce((a, c) => a + Math.round(c.delta * 100), 0)).toBe(Math.round(res.delta * 100))
    expect(res.check.equalsDelta).toBe(true)
    expect(JSON.parse(JSON.stringify(res))).toEqual(res)
    const empty = await tools.comparePeriodsTool({ a_from: '2029-11', a_to: '2029-11', b_from: '2030-02', b_to: '2030-02', scope: 'cards' })
    expect(empty.a.total).toBe(0)
    expect(empty.notes.some(n => n.includes('Period A'))).toBe(true)
    await expect(tools.comparePeriodsTool({ a_from: '2025-01', a_to: '2027-12', b_from: '2030-01', b_to: '2030-02', scope: 'all' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.comparePeriodsTool({ a_from: '2030-01', a_to: '2030-01', b_from: '2030-02', b_to: '2030-02', scope: 'all', kind: 'x' as never })).rejects.toBeInstanceOf(AskInputError)
  })

  it('folds categories past the top 40 into אחר so the total still adds up', async () => {
    const { categoryRowsToList } = await import('../tools-totals')
    const m = new Map<string, number>()
    for (let i = 0; i < 45; i++) m.set(`cat${i}`, 1000 + i)
    const list = categoryRowsToList(m, 40)
    expect(list.truncated).toBe(true)
    expect(list.items).toHaveLength(41)
    expect(list.items.reduce((a, c) => a + c.amount, 0)).toBe([...m.values()].reduce((a, b) => a + b, 0))
    expect(list.items.at(-1)?.name).toBe('אחר')
  })

  it('folds the averages the same way, and gives a category that only has an average no row', async () => {
    const { categoryRowsToList } = await import('../tools-totals')
    const m = new Map<string, number>([['a', 500], ['b', 400], ['c', 300], ['d', 200]])
    const averages = new Map<string, number>([['a', 50], ['c', 30], ['d', 20], ['only in the year', 70]])
    expect(categoryRowsToList(m, 2, undefined, averages)).toEqual({
      items: [{ name: 'a', amount: 500, average: 50 }, { name: 'b', amount: 400, average: 0 }, { name: 'אחר', amount: 500, average: 50 }],
      truncated: true,
    })
  })

  it('list_accounts and list_categories give names only', async () => {
    const accounts = await catalog.listAccountsTool()
    const names = accounts.accounts.map(a => a.name)
    expect(names).toContain('Old bank')
    expect(accounts.accounts.find(a => a.name === 'Old bank')?.archived).toBe(true)
    const main = accounts.accounts.find(a => a.name === 'בנק לאומי')
    expect(main).toMatchObject({ kind: 'bank', dataFrom: '2030-01-01', dataTo: '2030-03-04', archived: false })
    expect(JSON.stringify(accounts)).not.toContain('1234')
    expect(JSON.stringify(accounts)).not.toContain('4321')
    expect(names).toContain('MAX')
    const cats = await catalog.listCategoriesTool()
    expect(Array.isArray(cats.categories)).toBe(true)
    expect(cats.notes).toBeDefined()
  })
})
