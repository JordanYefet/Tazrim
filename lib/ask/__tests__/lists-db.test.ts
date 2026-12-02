// search / recurring / unusual tools over a made-up database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import type { ParsedBankTransaction, ParsedCCTransaction } from '@/lib/parsers/types'
import { AskInputError } from '../types'

let db: TestDb
let tools: typeof import('../tools-lists')

const bt = (month: number, day: number, over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, month - 1, day),
  originalDescription: 'RENTCO',
  description: 'RENTCO',
  debit: 0,
  credit: 0,
  balance: 1000,
  note: 'private note',
  reference: 'REF123456',
  sourceFile: 'bank-test.xls',
  ...over,
})
const cc = (month: number, day: number, over: Partial<ParsedCCTransaction> = {}): ParsedCCTransaction => ({
  transactionDate: new Date(2030, month - 1, day),
  billingDate: new Date(2030, month, 2),
  originalMerchantName: 'SHOPCO',
  merchantName: 'SHOPCO',
  category: 'Shopping',
  chargedAmount: 30,
  originalAmount: 30,
  originalCurrency: 'ILS',
  cardLastFour: '1234',
  transactionType: 'regular',
  notes: 'card note',
  cardProvider: 'MAX',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","cardLastFour","createdAt") VALUES ('acct_c4321','CREDIT_CARD','max','MAX 4321','4321',1900000000002);
`)
  usePrismaOn(db)
  const bank = await import('@/lib/db/bank')
  const cards = await import('@/lib/db/cards')
  const bankRows: ParsedBankTransaction[] = []
  for (let m = 1; m <= 7; m++) {
    bankRows.push(bt(m, 5, { originalDescription: 'STREAMCO', description: 'STREAMCO', debit: m <= 4 ? 49.9 : 59.9 }))
    bankRows.push(bt(m, 6, { originalDescription: 'GYMCO', description: 'GYMCO', debit: 120 }))
    bankRows.push(bt(m, 7, { originalDescription: 'DEADCO', description: 'DEADCO', debit: 80 }))
    bankRows.push(bt(m, 20, { originalDescription: 'FOODCO 12345678', description: 'FOODCO 12345678', debit: 300 + m }))
  }
  bankRows.push(bt(7, 25, { originalDescription: 'FOODCO 12345678', description: 'FOODCO 12345678', debit: 3000 }))
  bankRows.push(bt(7, 26, { originalDescription: 'DISMISSCO', description: 'DISMISSCO', debit: 400 }))
  bankRows.push(bt(7, 27, { originalDescription: 'DISMISSCO', description: 'DISMISSCO', debit: 400 }))
  for (let m = 1; m <= 7; m++) bankRows.push(bt(m, 9, { originalDescription: 'RECURCO', description: 'RECURCO', debit: m <= 4 ? 250 : 1000 }))
  bankRows.push(bt(7, 10, { originalDescription: 'DUPCO', description: 'DUPCO', debit: 500 }))
  bankRows.push(bt(7, 11, { originalDescription: 'DUPCO', description: 'DUPCO', debit: 500 }))
  bankRows.push(bt(7, 29, { originalDescription: 'MOVEDCO', description: 'MOVEDCO', debit: 77 }))
  bankRows.push(bt(7, 28, { originalDescription: 'PAYCO', description: 'PAYCO', credit: 5000 }))
  await bank.upsertBankTransactions(bankRows, 'acct_leumi')
  const cardRows: ParsedCCTransaction[] = []
  for (let i = 1; i <= 120; i++) cardRows.push(cc(3, (i % 27) + 1, { merchantName: 'BULKCO', originalMerchantName: 'BULKCO', chargedAmount: 10 + i, category: 'Bulk' }))
  await cards.upsertCCTransactions(cardRows, 'card.xlsx', 'acct_c4321')

  db.exec(`UPDATE "BankTransaction" SET "transfer"=1 WHERE "description"='MOVEDCO'`)
  const rec = await import('@/lib/db/recurring')
  const overview = await rec.getRecurringSeries()
  const dead = overview.series.find(s => s.name.includes('GYMCO'))
  if (!dead) throw new Error('GYMCO series missing')
  await rec.setRecurringStatus(dead, 'dismissed')
  const unusual = await import('@/lib/db/unusual')
  const flagged = await unusual.getUnusualTransactions()
  const dis = flagged.find(u => u.description === 'DISMISSCO')
  if (dis) await unusual.dismissUnusual({ source: dis.source, transactionId: dis.id })
  tools = await import('../tools-lists')
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('search_transactions', () => {
  it('returns exactly the listed keys, masked, with labelled accounts', async () => {
    const res = await tools.searchTransactionsTool({ text: 'FOODCO', limit: 3 })
    expect(res.rows).toHaveLength(3)
    for (const r of res.rows) {
      expect(Object.keys(r).sort()).toEqual(['account', 'amount', 'category', 'date', 'description', 'source', 'transfer'])
      expect(r.description).not.toMatch(/12345678/)
    }
    expect(res.rows[0].description).toContain('••••')
    expect(JSON.stringify(res)).not.toMatch(/private note|REF123456|card note|acct_/)
    expect(res.total).toBe(8)
    expect(res.truncated).toBe(true)
    expect(res.notes).toContain('amount: positive = money out, negative = money in')
    expect(res.notes).toContain('rows with transfer: true are moves between your own accounts and count in no total')
    expect(res.notes).toContain('card rows are dated by purchase date; totals count card charges in their billing month')
    const moved = await tools.searchTransactionsTool({ text: 'MOVEDCO' })
    expect(moved.rows[0].transfer).toBe(true)
    expect(res.rows[0].transfer).toBe(false)
    expect(JSON.stringify(moved)).not.toMatch(/העברה/)
    expect(res.rows[0].amount).toBe(3000)
  })

  it('caps the limit and flags truncation', async () => {
    const res = await tools.searchTransactionsTool({ text: 'BULKCO', limit: 100 })
    expect(res.rows).toHaveLength(100)
    expect(res.total).toBe(120)
    expect(res.truncated).toBe(true)
    expect(res.rows.every(r => r.account === 'MAX' && r.source === 'card')).toBe(true)
    await expect(tools.searchTransactionsTool({ text: 'x', limit: 101 })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.searchTransactionsTool({ text: 'x', limit: 0 })).rejects.toBeInstanceOf(AskInputError)
    const small = await tools.searchTransactionsTool({ text: 'PAYCO' })
    expect(small.truncated).toBe(false)
    expect(small.rows[0].amount).toBe(-5000)
  })

  it('filters by account name (label or raw), dates and amounts; bad input is an error', async () => {
    const byLabel = await tools.searchTransactionsTool({ accounts: [' max '] })
    expect(byLabel.total).toBe(120)
    const byRaw = await tools.searchTransactionsTool({ accounts: ['MAX 4321'], limit: 1 })
    expect(byRaw.total).toBe(120)
    const range = await tools.searchTransactionsTool({ text: 'GYMCO', from: '2030-02-01', to: '2030-03-31' })
    expect(range.total).toBe(2)
    const amt = await tools.searchTransactionsTool({ text: 'FOODCO', min_amount: 1000 })
    expect(amt.total).toBe(1)
    const err = await tools.searchTransactionsTool({ accounts: ['Nope'] }).catch(e => e)
    expect(err).toBeInstanceOf(AskInputError)
    expect(err.message).toContain('MAX')
    expect(err.message).not.toContain('4321')
    await expect(tools.searchTransactionsTool({ from: '2030-13-01' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.searchTransactionsTool({ from: '2030-03-01', to: '2030-02-01' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.searchTransactionsTool({ min_amount: 5, max_amount: 1 })).rejects.toBeInstanceOf(AskInputError)
  })
})

describe('list_recurring', () => {
  it('lists the price rise first and leaves dismissed and card payments out', async () => {
    const res = await tools.listRecurringTool({})
    const names = res.series.map(s => s.name)
    expect(names.some(n => n.includes('GYMCO'))).toBe(false)
    expect(res.series[0].name).toContain('STREAMCO')
    expect(res.series[0]).toMatchObject({ previousAmount: 49.9, change: 10, latestAmount: 59.9, active: true, confirmed: false, manual: false, installment: false })
    expect(res.series[0].changedSince).toMatch(/^2030-05-/)
    expect(res.priceChanges).toBe(1)
    expect(res.series.slice(1).every(s => s.change === null && s.previousAmount === null && s.changedSince === null)).toBe(true)
    expect(res.truncated).toBe(false)
    expect(JSON.parse(JSON.stringify(res))).toEqual(res)
  })

  it('include_inactive adds series that stopped', async () => {
    const active = await tools.listRecurringTool({})
    const all = await tools.listRecurringTool({ include_inactive: true })
    expect(all.series.length).toBeGreaterThanOrEqual(active.series.length)
    expect(active.series.every(s => s.active)).toBe(true)
  })
})

describe('list_unusual', () => {
  it('flags the spike with a reason, in the last 3 months, without dismissed rows', async () => {
    const res = await tools.listUnusualTool({})
    const spike = res.rows.find(r => r.amount === 3000)
    expect(spike).toBeDefined()
    expect(Object.keys(spike!).sort()).toEqual(['account', 'amount', 'category', 'date', 'description', 'reasons'])
    expect(spike!.reasons.length).toBeGreaterThan(0)
    expect(spike!.description).toContain('••••')
    expect(res.rows.some(r => r.description === 'DISMISSCO' && r.date === '2030-07-27')).toBe(false)
    expect(res.truncated).toBe(false)
    expect(res.notes.some(n => n.includes('2030-05'))).toBe(true)
  })

  it('exempts a recurring series whose price jumped, but still flags a duplicate', async () => {
    const res = await tools.listUnusualTool({})
    expect(res.rows.some(r => r.description === 'RECURCO')).toBe(false)
    expect(res.rows.some(r => r.description === 'DUPCO' && r.reasons.some(x => x.includes('duplicate')))).toBe(true)
  })

  it('respects an explicit range and rejects a bad one', async () => {
    const res = await tools.listUnusualTool({ from: '2030-01-01', to: '2030-02-28' })
    expect(res.rows.every(r => r.date >= '2030-01-01' && r.date <= '2030-02-28')).toBe(true)
    await expect(tools.listUnusualTool({ from: '2030-03-01', to: '2030-02-01' })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.listUnusualTool({ to: 'x' })).rejects.toBeInstanceOf(AskInputError)
  })
})
