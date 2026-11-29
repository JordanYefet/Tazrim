import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from './test-db'
import { parseSearchParams } from '../../search/query'

// ENG-30: lists show transfers (with their label); calculations don't. Made-up rows only.
let db: TestDb
let prisma: typeof import('../client')['prisma']
let search: typeof import('../search')
let bank: typeof import('../bank')
let uncategorized: typeof import('../uncategorized')
let bulk: typeof import('../bulk-category')

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES ('acct_fake_trading','BANK','otherbank','Fake trading',1900000000000);
INSERT INTO "BankTransaction" ("id","accountId","date","originalDescription","description","debit","credit","balance","category","ignored","transfer","transferAccountId","sourceFile") VALUES
  ('own_out','acct_leumi',1900000000000,'FAKE MOVE','FAKE MOVE',900,0,1000,NULL,0,1,'acct_fake_trading','f.xls'),
  ('own_in','acct_leumi',1900000100000,'FAKE MOVE','FAKE MOVE',0,300,1000,NULL,0,1,NULL,'f.xls'),
  ('hidden','acct_leumi',1900000200000,'FAKE MOVE','FAKE MOVE',50,0,1000,NULL,1,0,NULL,'f.xls'),
  ('plain','acct_leumi',1900000300000,'FAKE SHOP','FAKE SHOP',40,0,1000,NULL,0,0,NULL,'f.xls');`)
  usePrismaOn(db)
  prisma = (await import('../client')).prisma
  search = await import('../search')
  bank = await import('../bank')
  uncategorized = await import('../uncategorized')
  bulk = await import('../bulk-category')
})

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('lists keep transfers', () => {
  it('search shows a transfer with its label (target named when managed), and still hides hidden rows', async () => {
    const page = await search.searchTransactions(parseSearchParams(new URLSearchParams('q=FAKE')))
    const byId = new Map(page.results.map(r => [r.id, r]))
    expect([...byId.keys()].sort()).toEqual(['own_in', 'own_out', 'plain'])
    expect(byId.get('own_out')).toMatchObject({ transfer: true, transferLabel: 'העברה ← Fake trading', amount: 900 })
    expect(byId.get('own_in')).toMatchObject({ transfer: true, transferLabel: 'העברה מחשבון שלי' })
    expect(byId.get('plain')?.transfer).toBeUndefined()
  })

  it('the bank table query lists them (and names the target), hidden rows only on request', async () => {
    const rows = await bank.getBankTransactions({ accountId: 'acct_leumi', year: 2030 })
    const own = rows.find(r => r.id === 'own_out')
    expect(own).toMatchObject({ transfer: true, transferAccount: { displayName: 'Fake trading' } })
    expect(rows.map(r => r.id)).not.toContain('hidden')
    expect((await bank.getBankTransactions({ accountId: 'acct_leumi', year: 2030, showIgnored: true })).map(r => r.id)).toContain('hidden')
  })

  it('a category filter on the table leaves transfers out, as the donut does', async () => {
    const rows = await bank.getBankTransactions({ accountId: 'acct_leumi', year: 2030, category: 'ללא קטגוריה' })
    expect(rows.map(r => r.id)).toEqual(['plain'])
  })
})

describe('calculations skip transfers', () => {
  it('"uncategorised" counts neither hidden rows nor transfers, in the count and in a search for them', async () => {
    expect((await uncategorized.countUncategorized()).bank).toBe(1)
    const page = await search.searchTransactions(parseSearchParams(new URLSearchParams('uncategorized=1')))
    expect(page.results.map(r => r.id)).toEqual(['plain'])
  })

  it('a bulk category pick over a search never targets a transfer', async () => {
    const targets = await bulk.bulkTargetsFor(parseSearchParams(new URLSearchParams('q=FAKE')))
    expect(targets?.bankIds).toEqual(['plain'])
  })

  it('a contains-text rule gives categories to ordinary rows but never to a transfer', async () => {
    const keywords = await import('../keyword-rules')
    await prisma.category.create({ data: { id: 'kc1', name: 'Fake Food', kind: 'EXPENSE' } })
    const res = await keywords.saveKeywordRule({ pattern: 'FAKE', category: 'Fake Food' })
    expect(res.bankIds).toContain('plain')
    expect(res.bankIds).not.toContain('own_out')
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: 'own_out' } })).category).toBeNull()
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: 'plain' } })).category).toBe('Fake Food')
  })
})
