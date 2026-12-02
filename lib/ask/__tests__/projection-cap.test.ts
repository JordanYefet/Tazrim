// get_projection with more than 100 sources: the cap never cuts an interrupted or income source (ENG-82).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import type { ParsedBankTransaction } from '@/lib/parsers/types'

let db: TestDb
const today = new Date(2030, 6, 20)

const bt = (month: number, day: number, over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, month - 1, day),
  originalDescription: 'RENTCO',
  description: 'RENTCO',
  debit: 0,
  credit: 0,
  balance: 10000,
  note: '',
  reference: 'REF123456',
  sourceFile: 'bank-test.xls',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  const bank = await import('@/lib/db/bank')
  const rows: ParsedBankTransaction[] = []
  // 110 expense categories, every month, each far larger than the interrupted sources
  for (let i = 1; i <= 110; i++) {
    for (let m = 1; m <= 7; m++) rows.push(bt(m, 1 + (i % 25), { originalDescription: `SHOP${i}`, description: `SHOP${i}`, debit: 5000 + i * 37 + m * 11 }))
  }
  // An interrupted salary (3 of 6 window months) and a bonus seen in 2: both far below the 100 largest
  for (let m = 4; m <= 7; m++) rows.push(bt(m, 2, { originalDescription: 'SALARYCO', description: 'SALARYCO', credit: 900 }))
  for (const m of [5, 6]) rows.push(bt(m, 15, { originalDescription: 'BONUSCO', description: 'BONUSCO', credit: 200 }))
  await bank.upsertBankTransactions(rows, 'acct_leumi')
  const sets = Array.from({ length: 110 }, (_, k) => `UPDATE "BankTransaction" SET "category"='קטגוריה${k + 1}' WHERE "description"='SHOP${k + 1}';`).join('\n')
  db.exec(`${sets}\nUPDATE "BankTransaction" SET "category"='משכורת' WHERE "description"='SALARYCO'; UPDATE "BankTransaction" SET "category"='בונוס' WHERE "description"='BONUSCO';`)
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('get_projection source cap', () => {
  it('keeps every income source and every interrupted source even past the cap of 100', async () => {
    const tools = await import('../tools-projection')
    const res = await tools.getProjectionTool({ today })
    if ('insufficient' in res) throw new Error('expected a projection')
    const keys = res.assumptions.sources.map(s => s.key)
    expect(res.truncated).toBe(true)
    expect(keys).toContain('income:משכורת')
    expect(keys).toContain('income:בונוס')
    // the rest is still capped
    expect(keys.length).toBeLessThanOrEqual(100)
    expect(keys.length).toBeGreaterThan(90)
    // largest first, as before
    const amounts = res.assumptions.sources.map(s => s.monthlyAmount)
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a))
  })
})
