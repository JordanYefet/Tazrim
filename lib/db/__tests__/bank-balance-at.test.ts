import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from './test-db'
import type { ParsedBankTransaction } from '../../parsers/types'

// Made-up rows only. acct_leumi is seeded by createTestDb.
let db: TestDb
let bank: typeof import('../bank')

const row = (over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, 1, 10),
  originalDescription: 'FAKE SHOP',
  description: 'FAKE SHOP',
  debit: 50,
  credit: 0,
  balance: 1000,
  note: '',
  sourceFile: 'fake.xlsx',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  bank = await import('../bank')
})

beforeEach(() => db.exec(`DELETE FROM "BankTransaction";`))

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('getBankLatestAt', () => {
  it('carries the last balance into a month without rows', async () => {
    await bank.upsertBankTransactions(
      [row({ date: new Date(2030, 1, 3), balance: 900, description: 'FAKE A', originalDescription: 'FAKE A' }), row({ date: new Date(2030, 1, 20), balance: 1200 })],
      'acct_leumi'
    )
    const latest = await bank.getBankLatestAt('acct_leumi', 2030, 5)
    expect(latest?.balance).toBe(1200)
    expect(latest?.date).toEqual(new Date(2030, 1, 20))
  })

  it("takes the period's newest row when it has rows, not a later one", async () => {
    await bank.upsertBankTransactions(
      [row({ date: new Date(2030, 1, 20), balance: 1200 }), row({ date: new Date(2030, 3, 2), balance: 700, description: 'FAKE B', originalDescription: 'FAKE B' })],
      'acct_leumi'
    )
    expect((await bank.getBankLatestAt('acct_leumi', 2030, 2))?.balance).toBe(1200)
    expect((await bank.getBankLatestAt('acct_leumi', 2030))?.balance).toBe(700)
  })

  it('is undefined before the first row', async () => {
    await bank.upsertBankTransactions([row({ date: new Date(2030, 1, 20) })], 'acct_leumi')
    expect(await bank.getBankLatestAt('acct_leumi', 2030, 1)).toBeUndefined()
    expect(await bank.getBankBalanceAt('acct_leumi', 2030, 1)).toBeUndefined()
  })
})
