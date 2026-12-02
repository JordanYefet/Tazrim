// Card last fours never leave in descriptions or merchant names (ENG-82): search, recurring, unusual, compare.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import type { ParsedBankTransaction, ParsedCCTransaction } from '@/lib/parsers/types'

let db: TestDb

const bt = (month: number, day: number, over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, month - 1, day),
  originalDescription: 'RENTCO',
  description: 'RENTCO',
  debit: 0,
  credit: 0,
  balance: 1000,
  note: '',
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
  cardLastFour: '4321',
  transactionType: 'regular',
  notes: '',
  cardProvider: 'MAX',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  db.exec(`INSERT INTO "Account" ("id","kind","provider","displayName","cardLastFour","createdAt") VALUES ('acct_cardx','CREDIT_CARD','max','MAX 4321','4321',1900000000002);`)
  usePrismaOn(db)
  const bank = await import('@/lib/db/bank')
  const cards = await import('@/lib/db/cards')
  const rows: ParsedBankTransaction[] = []
  for (let m = 1; m <= 7; m++) rows.push(bt(m, 9, { originalDescription: 'GYMCO 4321', description: 'GYMCO 4321', debit: 120 }))
  rows.push(bt(7, 20, { originalDescription: 'PLAINCO', description: 'PLAINCO', debit: 100 }))
  rows.push(bt(7, 21, { originalDescription: 'ODDCO 4321', description: 'ODDCO 4321', debit: 9000 }))
  await bank.upsertBankTransactions(rows, 'acct_leumi')
  const cardRows: ParsedCCTransaction[] = []
  for (let m = 1; m <= 7; m++) cardRows.push(cc(m, 3, { merchantName: 'STREAMCO 4321', originalMerchantName: 'STREAMCO 4321', chargedAmount: 50 }))
  cardRows.push(cc(6, 10, { merchantName: 'NEWSHOP 4321', originalMerchantName: 'NEWSHOP 4321', chargedAmount: 700 }))
  await cards.upsertCCTransactions(cardRows, 'card.xlsx', 'acct_cardx')
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('last four of a card in descriptions', () => {
  it('search_transactions', async () => {
    const tools = await import('../tools-lists')
    const res = await tools.searchTransactionsTool({ from: '2030-01-01', to: '2030-12-31', limit: 100 })
    expect(res.rows.length).toBeGreaterThan(10)
    expect(JSON.stringify(res)).not.toContain('4321')
    expect(res.rows.some(r => r.description === 'STREAMCO')).toBe(true)
  })
  it('list_recurring', async () => {
    const tools = await import('../tools-lists')
    const res = await tools.listRecurringTool({ include_inactive: true })
    expect(res.series.length).toBeGreaterThan(0)
    expect(JSON.stringify(res)).not.toContain('4321')
  })
  it('list_unusual', async () => {
    const tools = await import('../tools-lists')
    const res = await tools.listUnusualTool({ from: '2030-01-01', to: '2030-12-31' })
    expect(JSON.stringify(res)).not.toContain('4321')
  })
  it('compare_periods merchants and annotations', async () => {
    const totals = await import('../tools-totals')
    const res = await totals.comparePeriodsTool({ a_from: '2030-06', a_to: '2030-06', b_from: '2030-07', b_to: '2030-07', scope: 'all', kind: 'expense' })
    const text = JSON.stringify(res)
    expect(text).toContain('NEWSHOP')
    expect(text).not.toContain('4321')
  })
  it('get_projection recurring names', async () => {
    const proj = await import('../tools-projection')
    const res = await proj.getProjectionTool({ today: new Date(2030, 6, 20) })
    expect(JSON.stringify(res)).not.toContain('4321')
  })
})
