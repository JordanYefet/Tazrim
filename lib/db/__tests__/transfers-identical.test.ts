import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from './test-db'
import { countsInTotals } from '../../insights/transfer'

/**
 * ENG-30: a transfer between the owner's own accounts counts exactly like a hidden row in every
 * number. The same fixture is read three times (nothing marked, the broker rows hidden, the broker
 * rows marked as transfers); every aggregate of "hidden" must equal the one of "transfer".
 * Made-up rows only.
 */

let db: TestDb
let prisma: typeof import('../client')['prisma']
let bank: typeof import('../bank')
let cats: typeof import('../bank-categories')
let year: typeof import('../category-year')
let projection: typeof import('../projection')
let recurring: typeof import('../recurring')
let unusual: typeof import('../unusual')
let uncategorized: typeof import('../uncategorized')
let manual: typeof import('../manual-recurring')

let seq = 0
async function row(date: Date, over: { debit?: number; credit?: number; description: string; category?: string | null }) {
  await prisma.bankTransaction.create({
    data: {
      id: `t${String(++seq).padStart(3, '0')}`,
      accountId: 'acct_leumi',
      date,
      originalDescription: over.description,
      description: over.description,
      debit: over.debit ?? 0,
      credit: over.credit ?? 0,
      balance: 1000 + seq,
      category: over.category ?? null,
      sourceFile: 'fake.xlsx',
    },
  })
}

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES ('acct_fake_broker','BANK','otherbank','Fake broker',1900000000000);
INSERT INTO "Category" ("id","name","kind") VALUES ('k1','Fake Rent','EXPENSE'), ('k2','Fake Salary','INCOME'), ('k3','Fake Gym','EXPENSE');
`)
  usePrismaOn(db)
  prisma = (await import('../client')).prisma
  bank = await import('../bank')
  cats = await import('../bank-categories')
  year = await import('../category-year')
  projection = await import('../projection')
  recurring = await import('../recurring')
  unusual = await import('../unusual')
  uncategorized = await import('../uncategorized')
  manual = await import('../manual-recurring')
  for (let m = 0; m < 8; m++) {
    await row(new Date(2030, m, 1), { description: 'FAKE SALARY', credit: 9000, category: 'Fake Salary' })
    await row(new Date(2030, m, 5), { description: 'FAKE LANDLORD', debit: 3000, category: 'Fake Rent' })
    await row(new Date(2030, m, 12), { description: 'FAKE GYM', debit: 120, category: 'Fake Gym' })
    await row(new Date(2030, m, 20), { description: 'FAKE BROKER', debit: 2500 })
    await row(new Date(2030, m, 22), { description: 'FAKE MYSTERY', debit: 30 + m * 7 })
  }
  // One incoming move from the same own account, and a one-off big debit the outlier check can see
  await row(new Date(2030, 3, 25), { description: 'FAKE BROKER', credit: 4000 })
  await row(new Date(2030, 5, 9), { description: 'FAKE ONE-OFF', debit: 7000 })
})

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

beforeEach(async () => {
  await prisma.bankTransaction.updateMany({ data: { ignored: false, transfer: false, transferAccountId: null } })
})

type Mode = 'plain' | 'ignored' | 'transfer'
async function mark(mode: Mode) {
  const data = mode === 'ignored' ? { ignored: true } : mode === 'transfer' ? { transfer: true } : {}
  await prisma.bankTransaction.updateMany({ where: { originalDescription: 'FAKE BROKER' }, data })
}

/** Every aggregate that adds rows up, detects or suggests, for the fixture in its current state */
async function aggregates() {
  const today = new Date(2030, 7, 20)
  const brokerOut = (await prisma.bankTransaction.findFirstOrThrow({ where: { originalDescription: 'FAKE LANDLORD' } })).id
  const rec = await recurring.getRecurringSeries({ today })
  const proj = await projection.getProjection({ today })
  return {
    monthly: await bank.getBankMonthlySummary(2030, 'acct_leumi'),
    monthlyAll: await bank.getBankMonthlySummary(2030),
    categoryOut: await cats.getBankCategoryMonthly('acct_leumi', 2030, 'OUT'),
    categoryIn: await cats.getBankCategoryMonthly('acct_leumi', 2030, 'IN'),
    statsYear: await cats.getBankCategoryStats('acct_leumi', 2030, undefined, 'OUT'),
    statsMonth: await cats.getBankCategoryStats('acct_leumi', 2030, 4, 'IN'),
    categoryYear: await year.getCategoryYearRows({ bankIds: ['acct_leumi'], cardIds: [], year: 2030, category: 'Fake Rent', kind: 'EXPENSE' }),
    merchantYear: await year.getMerchantYear({ source: 'bank', id: brokerOut, year: 2030 }),
    uncategorized: await uncategorized.countUncategorized(),
    recurring: { series: rec.series, ids: rec.transactionIds },
    unusual: await unusual.getUnusualTransactions({ since: '2030-01-01', until: '2030-12-31' }),
    latest: await unusual.latestTransactionDate(),
    projection: proj,
  }
}

describe('a transfer counts like a hidden row', () => {
  it('every aggregate is identical whether the rows are hidden or marked as transfers', async () => {
    await mark('plain')
    const plain = await aggregates()
    await mark('ignored')
    const hidden = await aggregates()
    await prisma.bankTransaction.updateMany({ data: { ignored: false } })
    await mark('transfer')
    const transfer = await aggregates()

    // Sanity: the rows do matter, so the equality below proves something
    expect(hidden.monthly).not.toEqual(plain.monthly)
    expect(hidden.monthly[1].expense).toBe(3000 + 120 + 30)
    expect(hidden.monthly[4].income).toBe(9000)

    for (const key of Object.keys(hidden) as (keyof typeof hidden)[]) {
      expect(transfer[key], key).toEqual(hidden[key])
    }
  })

  it('the manual-recurring detector rows leave transfers out like hidden ones', async () => {
    const preview = () =>
      manual.previewManualSeries({
        accountId: 'acct_leumi', cadence: 'monthly', pattern: 'FAKE BROKER', dayFrom: null, dayTo: null,
        amountMin: null, amountMax: null, attachedIds: [], detachedIds: [],
      })
    await mark('ignored')
    const hidden = await preview()
    await prisma.bankTransaction.updateMany({ data: { ignored: false } })
    await mark('transfer')
    const transfer = await preview()
    expect(JSON.stringify(transfer)).toBe(JSON.stringify(hidden))
    await mark('plain')
    await prisma.bankTransaction.updateMany({ data: { transfer: false } })
    expect(JSON.stringify(await preview())).not.toBe(JSON.stringify(hidden))
  })

  it('countsInTotals: neither hidden nor a transfer', () => {
    expect(countsInTotals({ ignored: false })).toBe(true)
    expect(countsInTotals({ ignored: false, transfer: false })).toBe(true)
    expect(countsInTotals({ ignored: true })).toBe(false)
    expect(countsInTotals({ ignored: false, transfer: true })).toBe(false)
  })
})
