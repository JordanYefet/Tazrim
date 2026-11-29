import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from './test-db'
import type { ParsedBankTransaction } from '../../parsers/types'

// Made-up rows only. acct_leumi is seeded by createTestDb; a second Leumi account (the target),
// another bank's account and an archived-free card sit next to it.
let db: TestDb
let bank: typeof import('../bank')
let cats: typeof import('../bank-categories')
let transfers: typeof import('../bank-transfers')
let store: typeof import('@/lib/upload/import')

const row = (over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, 1, 10),
  originalDescription: 'FAKE BROKER',
  description: 'FAKE BROKER',
  debit: 500,
  credit: 0,
  balance: 1000,
  note: '',
  sourceFile: 'fake.xlsx',
  ...over,
})

type Marks = { transfer: number; transferAccountId: string | null; transferManual: number; ignored: number; category: string | null }
const marks = (id: string) =>
  db.query<Marks>(`SELECT transfer, transferAccountId, transferManual, ignored, category FROM "BankTransaction" WHERE id = '${id}'`)[0]
const idOf = (accountId: string, description: string, day: number) =>
  db.query<{ id: string }>(
    `SELECT id FROM "BankTransaction" WHERE accountId = '${accountId}' AND originalDescription = '${description}' AND date = ${new Date(2030, 1, day).getTime()}`
  )[0].id

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES
  ('acct_fake_leumi2', 'BANK', 'leumi', 'Fake second bank', 1900000000000),
  ('acct_fake_other', 'BANK', 'otherbank', 'Fake other bank', 1900000000000);
INSERT INTO "Category" ("id","name","kind") VALUES ('k1','Fake Food','EXPENSE'), ('k2','Fake Salary','INCOME');
`)
  usePrismaOn(db)
  bank = await import('../bank')
  cats = await import('../bank-categories')
  transfers = await import('../bank-transfers')
  store = await import('@/lib/upload/import')
})

beforeEach(() => db.exec(`DELETE FROM "BankTransaction"; DELETE FROM "BankTransferRule"; DELETE FROM "BankCategoryRule"; DELETE FROM "GenericDescription";`))

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('marking one row', () => {
  it('marks it as a transfer to an own account that is not managed, clearing category and hidden flag', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    db.exec(`UPDATE "BankTransaction" SET category='Fake Food', ignored=true WHERE id='${id}'`)
    const res = await transfers.setBankTransfer({ id, transfer: true, scope: 'row' })
    expect(res.updatedIds).toEqual([id])
    expect(marks(id)).toEqual({ transfer: 1, transferAccountId: null, transferManual: 1, ignored: 0, category: null })
  })

  it('marks it with a managed target, and unmarks it', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    await transfers.setBankTransfer({ id, transfer: true, targetAccountId: 'acct_fake_leumi2', scope: 'row' })
    expect(marks(id)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_leumi2' })
    await transfers.setBankTransfer({ id, transfer: false, scope: 'row' })
    expect(marks(id)).toMatchObject({ transfer: 0, transferAccountId: null })
  })

  it('refuses its own account, a card and an unknown account as the target', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    for (const target of ['acct_leumi', 'acct_max', 'nope']) {
      await expect(transfers.setBankTransfer({ id, transfer: true, targetAccountId: target, scope: 'row' })).rejects.toMatchObject({ status: 400 })
    }
    expect(marks(id).transfer).toBe(0)
  })

  it('refuses the card payment row', async () => {
    await bank.upsertBankTransactions([row({ originalDescription: 'מקס איט פיננסים', description: 'מקס איט פיננסים' })], 'acct_leumi')
    const id = idOf('acct_leumi', 'מקס איט פיננסים', 10)
    await expect(transfers.setBankTransfer({ id, transfer: true, scope: 'row' })).rejects.toMatchObject({ status: 400 })
    expect(marks(id).transfer).toBe(0)
  })

  it('404 for a row that is not there', async () => {
    await expect(transfers.setBankTransfer({ id: 'nope', transfer: true, scope: 'row' })).rejects.toMatchObject({ status: 404 })
  })

  it('hiding a transfer takes the mark off: never both', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    await transfers.setBankTransfer({ id, transfer: true, targetAccountId: 'acct_fake_leumi2', scope: 'row' })
    await bank.updateBankTransaction(id, { ignored: true })
    expect(marks(id)).toMatchObject({ transfer: 0, transferAccountId: null, ignored: 1 })
  })

  it('a transfer takes no category: a pick, a rule and a bulk pick all leave it out or refuse', async () => {
    await bank.upsertBankTransactions([row(), row({ date: new Date(2030, 1, 11) })], 'acct_leumi')
    const a = idOf('acct_leumi', 'FAKE BROKER', 10)
    const b = idOf('acct_leumi', 'FAKE BROKER', 11)
    await transfers.setBankTransfer({ id: a, transfer: true, scope: 'row' })
    await expect(cats.setBankCategory({ id: a, category: 'Fake Food', scope: 'row' })).rejects.toMatchObject({ status: 400 })
    await expect(cats.setBankCategoryMany({ ids: [a, b], category: 'Fake Food' })).rejects.toMatchObject({ status: 400 })
    // A category rule for the description reaches the other row but never the transfer
    const res = await cats.setBankCategory({ id: b, category: 'Fake Food', scope: 'rule' })
    expect(res.updatedIds).toEqual([b])
    expect(marks(a).category).toBeNull()
    expect(marks(b).category).toBe('Fake Food')
  })
})

describe('the rule', () => {
  it('marks matching rows not marked by hand, in its direction, at its provider only', async () => {
    await bank.upsertBankTransactions(
      [row(), row({ date: new Date(2030, 1, 11) }), row({ date: new Date(2030, 1, 12), debit: 0, credit: 90 }), row({ date: new Date(2030, 1, 13), description: 'x', originalDescription: 'FAKE OTHER' })],
      'acct_leumi'
    )
    await bank.upsertBankTransactions([row()], 'acct_fake_leumi2')
    await bank.upsertBankTransactions([row()], 'acct_fake_other')
    const [a, b, credit, other] = [idOf('acct_leumi', 'FAKE BROKER', 10), idOf('acct_leumi', 'FAKE BROKER', 11), idOf('acct_leumi', 'FAKE BROKER', 12), idOf('acct_leumi', 'FAKE OTHER', 13)]
    const sibling = idOf('acct_fake_leumi2', 'FAKE BROKER', 10)
    const otherBank = idOf('acct_fake_other', 'FAKE BROKER', 10)
    // b was un-marked by hand: the rule must not reach it
    await transfers.setBankTransfer({ id: b, transfer: false, scope: 'row' })
    // a is hidden: the rule from another row doesn't un-hide it
    db.exec(`UPDATE "BankTransaction" SET ignored=true WHERE id='${a}'`)
    db.exec(`UPDATE "BankTransaction" SET category='Fake Food' WHERE id='${sibling}'`)

    const res = await transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT', targetAccountId: 'acct_fake_other' })
    expect(res.updatedIds).toEqual([sibling])
    expect(marks(sibling)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_other', transferManual: 0, category: null })
    expect(marks(a).transfer).toBe(0)
    expect(marks(b).transfer).toBe(0)
    expect(marks(credit).transfer).toBe(0)
    expect(marks(other).transfer).toBe(0)
    expect(marks(otherBank).transfer).toBe(0)
  })

  it('saved from a row (scope rule): this row follows it, even hidden; clearing removes the rule and only its marks', async () => {
    await bank.upsertBankTransactions([row(), row({ date: new Date(2030, 1, 11) }), row({ date: new Date(2030, 1, 12) })], 'acct_leumi')
    const [a, b, c] = [10, 11, 12].map(d => idOf('acct_leumi', 'FAKE BROKER', d))
    db.exec(`UPDATE "BankTransaction" SET ignored=true WHERE id='${a}'`)
    await transfers.setBankTransfer({ id: c, transfer: true, targetAccountId: 'acct_fake_other', scope: 'row' })

    const res = await transfers.setBankTransfer({ id: a, transfer: true, scope: 'rule' })
    expect(new Set(res.updatedIds)).toEqual(new Set([a, b]))
    expect(marks(a)).toMatchObject({ transfer: 1, ignored: 0, transferManual: 0 })
    expect(marks(b)).toMatchObject({ transfer: 1, transferManual: 0 })
    // c was marked by hand: its target stays
    expect(marks(c)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_other', transferManual: 1 })

    await transfers.setBankTransfer({ id: a, transfer: false, scope: 'rule' })
    expect(db.query(`SELECT * FROM "BankTransferRule"`)).toHaveLength(0)
    expect(marks(a).transfer).toBe(0)
    expect(marks(b).transfer).toBe(0)
    expect(marks(c)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_other' })
  })

  it('removeBankTransferRule un-marks what the rule marked, not hand marks', async () => {
    await bank.upsertBankTransactions([row(), row({ date: new Date(2030, 1, 11) })], 'acct_leumi')
    const [a, b] = [10, 11].map(d => idOf('acct_leumi', 'FAKE BROKER', d))
    await transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT' })
    await transfers.setBankTransfer({ id: b, transfer: true, targetAccountId: 'acct_fake_other', scope: 'row' })
    await transfers.removeBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT' })
    expect(marks(a).transfer).toBe(0)
    expect(marks(b).transfer).toBe(1)
  })

  it('a generic description takes no rule', async () => {
    await bank.upsertBankTransactions([row({ originalDescription: 'FAKE CHEQUE', description: 'FAKE CHEQUE' })], 'acct_leumi')
    db.exec(`INSERT INTO "GenericDescription" ("id","description","createdAt") VALUES ('g1','FAKE CHEQUE',1900000000000)`)
    const id = idOf('acct_leumi', 'FAKE CHEQUE', 10)
    await expect(transfers.setBankTransfer({ id, transfer: true, scope: 'rule' })).rejects.toMatchObject({ status: 400 })
    await expect(transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE CHEQUE', direction: 'OUT' })).rejects.toMatchObject({ status: 400 })
    // The row itself can still be marked by hand
    await transfers.setBankTransfer({ id, transfer: true, scope: 'row' })
    expect(marks(id).transfer).toBe(1)
  })

  it('a deleted target account leaves the rule and its rows as "not managed here"', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    db.exec(`INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES ('acct_fake_gone','BANK','gone','Fake gone',1900000000000)`)
    await transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT', targetAccountId: 'acct_fake_gone' })
    expect(marks(id).transferAccountId).toBe('acct_fake_gone')
    db.exec(`PRAGMA foreign_keys=ON; DELETE FROM "Account" WHERE id='acct_fake_gone'`)
    expect(marks(id)).toMatchObject({ transfer: 1, transferAccountId: null })
    expect(db.query<{ transferAccountId: string | null }>(`SELECT transferAccountId FROM "BankTransferRule"`)[0].transferAccountId).toBeNull()
  })
})

describe('new rows (upload and sync both store through upsertBankTransactions)', () => {
  it('applies the rule to new rows of its provider and direction, without a category; others are left alone', async () => {
    await transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT', targetAccountId: 'acct_fake_other' })
    db.exec(`INSERT INTO "BankCategoryRule" ("id","provider","originalDescription","direction","category") VALUES ('r1','leumi','FAKE BROKER','OUT','Fake Food')`)
    const res = await bank.upsertBankTransactions(
      [row(), row({ date: new Date(2030, 1, 11), debit: 0, credit: 70 }), row({ date: new Date(2030, 1, 12), originalDescription: 'FAKE SHOP', description: 'FAKE SHOP' })],
      'acct_fake_leumi2'
    )
    expect(res.created).toBe(3)
    const [out, income, shop] = [idOf('acct_fake_leumi2', 'FAKE BROKER', 10), idOf('acct_fake_leumi2', 'FAKE BROKER', 11), idOf('acct_fake_leumi2', 'FAKE SHOP', 12)]
    expect(marks(out)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_other', transferManual: 0, category: null })
    expect(marks(income).transfer).toBe(0)
    expect(marks(shop).transfer).toBe(0)
    // Another provider's account doesn't take it
    await bank.upsertBankTransactions([row()], 'acct_fake_other')
    expect(marks(idOf('acct_fake_other', 'FAKE BROKER', 10)).transfer).toBe(0)
  })

  it('a card-payment description never takes a rule', async () => {
    db.exec(`INSERT INTO "BankTransferRule" ("id","provider","originalDescription","direction") VALUES ('x1','leumi','מקס איט פיננסים','OUT')`)
    await bank.upsertBankTransactions([row({ originalDescription: 'מקס איט פיננסים', description: 'מקס איט פיננסים' })], 'acct_leumi')
    expect(marks(idOf('acct_leumi', 'מקס איט פיננסים', 10)).transfer).toBe(0)
  })

  it('the shared storeRows path (an uploaded file and a sync) applies it too', async () => {
    await transfers.setBankTransferRule({ provider: 'leumi', originalDescription: 'FAKE BROKER', direction: 'OUT' })
    const account = { id: 'acct_leumi', kind: 'BANK' as const, provider: 'leumi' }
    const result = await store.storeRows(account as never, { ok: true, kind: 'bank', rows: [row()] }, 'fake-sync.xlsx', {})
    expect(result).toMatchObject({ ok: true, created: 1 })
    expect(marks(idOf('acct_leumi', 'FAKE BROKER', 10)).transfer).toBe(1)
  })

  it('a row marked by hand keeps its mark when the same file is imported again', async () => {
    await bank.upsertBankTransactions([row()], 'acct_leumi')
    const id = idOf('acct_leumi', 'FAKE BROKER', 10)
    await transfers.setBankTransfer({ id, transfer: true, targetAccountId: 'acct_fake_other', scope: 'row' })
    const again = await bank.upsertBankTransactions([row()], 'acct_leumi')
    expect(again).toMatchObject({ created: 0, skipped: 1 })
    expect(marks(id)).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_other' })
  })
})
