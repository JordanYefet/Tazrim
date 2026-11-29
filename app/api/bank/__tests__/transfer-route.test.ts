import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

// Made-up values only.

let db: TestDb
let tx: typeof import('../transactions/[id]/route')
let rules: typeof import('../transfer-rules/route')

const patch = (id: string, body: unknown) =>
  tx.PATCH(
    new NextRequest(`http://localhost:3000/api/bank/transactions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  )
const rule = (method: 'POST' | 'DELETE', body: unknown) =>
  (method === 'POST' ? rules.POST : rules.DELETE)(
    new NextRequest('http://localhost:3000/api/bank/transfer-rules', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
const state = (id: string) =>
  db.query<{ transfer: number; ignored: number; transferAccountId: string | null }>(
    `SELECT transfer, ignored, transferAccountId FROM "BankTransaction" WHERE id = '${id}'`
  )[0]

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES ('acct_fake_b2','BANK','leumi','Fake second bank',1900000000000);
INSERT INTO "BankTransaction" ("id","accountId","date","originalDescription","description","debit","credit","balance","sourceFile") VALUES
  ('t1','acct_leumi',1900000000000,'FAKE BROKER','FAKE BROKER',100,0,1000,'fake.xlsx'),
  ('t2','acct_leumi',1900000100000,'FAKE BROKER','FAKE BROKER',200,0,1000,'fake.xlsx'),
  ('t3','acct_leumi',1900000200000,'מקס איט פיננסים','מקס איט פיננסים',300,0,1000,'fake.xlsx'),
  ('t4','acct_leumi',1900000300000,'FAKE RENT BROKER','FAKE RENT BROKER',400,0,1000,'fake.xlsx');`)
  usePrismaOn(db)
  tx = await import('../transactions/[id]/route')
  rules = await import('../transfer-rules/route')
})

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

describe('PATCH /api/bank/transactions/[id] with transfer', () => {
  it('marks a row (target optional), then unmarks it', async () => {
    expect((await patch('t1', { transfer: true, transferScope: 'row' })).status).toBe(200)
    expect(state('t1')).toEqual({ transfer: 1, ignored: 0, transferAccountId: null })
    expect((await patch('t1', { transfer: true, transferAccountId: 'acct_fake_b2', transferScope: 'row' })).status).toBe(200)
    expect(state('t1').transferAccountId).toBe('acct_fake_b2')
    expect((await patch('t1', { transfer: false, transferScope: 'row' })).status).toBe(200)
    expect(state('t1')).toEqual({ transfer: 0, ignored: 0, transferAccountId: null })
  })

  it('marking clears hidden, hiding clears the mark, and both at once is refused', async () => {
    await patch('t2', { ignored: true })
    expect(state('t2').ignored).toBe(1)
    await patch('t2', { transfer: true, transferScope: 'row' })
    expect(state('t2')).toMatchObject({ transfer: 1, ignored: 0 })
    await patch('t2', { ignored: true })
    expect(state('t2')).toMatchObject({ transfer: 0, ignored: 1 })
    const both = await patch('t2', { transfer: true, ignored: true, transferScope: 'row' })
    expect(both.status).toBe(400)
    expect(state('t2')).toMatchObject({ transfer: 0, ignored: 1 })
  })

  it('refuses the card payment row (400) and an unknown row (404)', async () => {
    expect((await patch('t3', { transfer: true, transferScope: 'row' })).status).toBe(400)
    expect(state('t3').transfer).toBe(0)
    expect((await patch('nope', { transfer: true, transferScope: 'row' })).status).toBe(404)
  })

  it('400 for a missing scope, a non-boolean transfer and a bad or unknown target', async () => {
    expect((await patch('t1', { transfer: true })).status).toBe(400)
    expect((await patch('t1', { transfer: 'yes', transferScope: 'row' })).status).toBe(400)
    expect((await patch('t1', { transfer: true, transferAccountId: 5, transferScope: 'row' })).status).toBe(400)
    expect((await patch('t1', { transfer: true, transferAccountId: 'acct_max', transferScope: 'row' })).status).toBe(400)
    expect(state('t1').transfer).toBe(0)
  })
})

describe('/api/bank/transfer-rules', () => {
  it('POST saves a rule and marks the rows; DELETE removes it and un-marks them', async () => {
    const res = await rule('POST', { provider: 'leumi', originalDescription: 'FAKE RENT BROKER', direction: 'OUT', transferAccountId: 'acct_fake_b2' })
    expect(res.status).toBe(200)
    // t1 was un-marked by hand earlier, so the rule leaves it alone
    expect(state('t1').transfer).toBe(0)
    expect(state('t4')).toMatchObject({ transfer: 1, transferAccountId: 'acct_fake_b2' })
    expect((await rule('DELETE', { provider: 'leumi', originalDescription: 'FAKE RENT BROKER', direction: 'OUT' })).status).toBe(200)
    expect(state('t4').transfer).toBe(0)
  })

  it('400 for missing fields', async () => {
    for (const body of [{}, { provider: 'leumi' }, { provider: 'leumi', originalDescription: 'X', direction: 'SIDEWAYS' }]) {
      expect((await rule('POST', body)).status).toBe(400)
      expect((await rule('DELETE', body)).status).toBe(400)
    }
  })
})
