import { describe, expect, it } from 'vitest'
import { comparePeriods } from '../compare'
import { categoryTotals } from '../totals'
import { CARD_PAYMENT_CATEGORY } from '@/lib/insights/bank-categories'
import { CARD_ITEM_NAME } from '@/lib/insights/projection'
import type { AskBankRow, AskCardRow, AskRows, Scope } from '../types'

const A = { from: '2030-01', to: '2030-01' }
const B = { from: '2030-02', to: '2030-02' }

const bank = (over: Partial<AskBankRow> = {}): AskBankRow => ({
  id: Math.random().toString(),
  accountId: 'b1',
  date: '2030-02-10',
  debit: 0,
  credit: 0,
  category: 'Rent',
  merchant: 'rentco',
  description: 'RENTCO',
  isCardPayment: false,
  ...over,
})
const card = (amount: number, category: string, merchant: string, billingDate: string, over: Partial<AskCardRow> = {}): AskCardRow => ({
  id: Math.random().toString(),
  accountId: 'c1',
  billingDate,
  amount,
  category,
  merchant: merchant.toLowerCase(),
  description: merchant,
  isInstallment: false,
  ...over,
})
const rows = (b: AskBankRow[], c: AskCardRow[]): AskRows => ({ bank: b, cards: c, latestDataDate: '2030-02-28', earliestDataDate: '2030-01-01' })
const ag = (x: number) => Math.round(x * 100)

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function expectIdentities(c: ReturnType<typeof comparePeriods>) {
  expect(ag(c.delta)).toBe(ag(c.b.total) - ag(c.a.total))
  expect(c.categories.reduce((s, x) => s + ag(x.delta), 0)).toBe(ag(c.delta))
  for (const cat of c.categories) {
    expect(ag(cat.delta)).toBe(ag(cat.b) - ag(cat.a))
    expect(cat.merchants.reduce((s, m) => s + ag(m.delta), 0) + ag(cat.other)).toBe(ag(cat.delta))
    for (const m of cat.merchants) expect(ag(m.delta)).toBe(ag(m.b) - ag(m.a))
  }
  expect(c.check.equalsDelta).toBe(true)
  expect(ag(c.check.sumOfCategoryDeltas)).toBe(ag(c.delta))
}

describe('comparePeriods', () => {
  it('explains a card drop: parts add up per category and in total', () => {
    const data = rows([], [
      card(5000, 'Food', 'SHOPCO', '2030-01-02'),
      card(3000, 'Food', 'MARKETCO', '2030-01-09'),
      card(6000, 'Travel', 'FLYCO', '2030-01-12'),
      card(1000, 'Fun', 'GAMECO', '2030-01-20'),
      card(4000, 'Food', 'SHOPCO', '2030-02-02'),
      card(500, 'Food', 'MARKETCO', '2030-02-09'),
      card(200, 'Fun', 'GAMECO', '2030-02-20'),
    ])
    const c = comparePeriods(data, { a: A, b: B, scope: 'cards', kind: 'expense' })
    expect(c.deltaMeaning).toBe('b minus a')
    expect(c.a.total).toBe(15000)
    expect(c.b.total).toBe(4700)
    expect(c.delta).toBe(-10300)
    expect(c.categories.map(x => x.name)).toEqual(['Travel', 'Food', 'Fun'])
    const food = c.categories.find(x => x.name === 'Food')!
    expect(food.delta).toBe(-3500)
    expect(food.merchants.map(m => m.name)).toEqual(['MARKETCO', 'SHOPCO'])
    expectIdentities(c)
  })

  it('category amounts equal categoryTotals for both periods in every scope', () => {
    const data = rows(
      [
        bank({ debit: 2000, date: '2030-01-05' }),
        bank({ debit: 1000, date: '2030-01-06', category: CARD_PAYMENT_CATEGORY, isCardPayment: true, merchant: 'cardco', description: 'CARDCO' }),
        bank({ debit: 5000, date: '2030-02-06', category: CARD_PAYMENT_CATEGORY, isCardPayment: true, merchant: 'cardco', description: 'CARDCO' }),
        bank({ credit: 9000, date: '2030-02-01', category: 'Salary', merchant: 'workco', description: 'WORKCO' }),
      ],
      [card(600, 'Food', 'SHOPCO', '2030-01-02'), card(900, 'Food', 'SHOPCO', '2030-02-02'), card(-50, 'Food', 'SHOPCO', '2030-02-03')]
    )
    for (const scope of ['all', 'bank', 'cards'] as Scope[]) {
      for (const kind of ['expense', 'income'] as const) {
        const c = comparePeriods(data, { a: A, b: B, scope, kind })
        const ta = categoryTotals(data, scope, A, kind)
        const tb = categoryTotals(data, scope, B, kind)
        for (const cat of c.categories) {
          expect(ag(cat.a)).toBe(ta.get(cat.name) ?? 0)
          expect(ag(cat.b)).toBe(tb.get(cat.name) ?? 0)
        }
        expect(ag(c.a.total)).toBe([...ta.values()].reduce((s, x) => s + x, 0))
        expectIdentities(c)
      }
    }
  })

  it('shows the unexplained card payment as its own category and merchant in all scope', () => {
    const data = rows(
      [bank({ debit: 5000, date: '2030-02-06', category: CARD_PAYMENT_CATEGORY, isCardPayment: true })],
      [card(1000, 'Food', 'SHOPCO', '2030-02-02')]
    )
    const c = comparePeriods(data, { a: A, b: B, scope: 'all', kind: 'expense' })
    const rest = c.categories.find(x => x.name === CARD_ITEM_NAME)!
    expect(rest.delta).toBe(4000)
    expect(rest.merchants).toEqual([{ name: 'תשלום כרטיס ללא פירוט', a: 0, b: 4000, delta: 4000 }])
    expect(rest.other).toBe(0)
    expectIdentities(c)
  })

  it('holds exactly over 300 seeded random rows with agorot amounts', () => {
    const rnd = mulberry32(42)
    const cats = ['Food', 'Fun', 'Travel', 'Home']
    const merchants = Array.from({ length: 12 }, (_, i) => `SHOP${i}`)
    const cs: AskCardRow[] = []
    for (let i = 0; i < 300; i++) {
      const amount = Math.round((rnd() * 900 - 50) * 100) / 100
      cs.push(card(amount, cats[Math.floor(rnd() * 4)], merchants[Math.floor(rnd() * 12)], rnd() < 0.5 ? '2030-01-15' : '2030-02-15'))
    }
    const bs = Array.from({ length: 40 }, () =>
      bank({ debit: Math.round(rnd() * 100000) / 100, date: rnd() < 0.5 ? '2030-01-09' : '2030-02-09', category: cats[Math.floor(rnd() * 4)], merchant: `b${Math.floor(rnd() * 5)}`, description: 'X' })
    )
    const data = rows(bs, cs)
    for (const scope of ['all', 'bank', 'cards'] as Scope[]) expectIdentities(comparePeriods(data, { a: A, b: B, scope, kind: 'expense' }))
  })

  it('holds with card-payment bank rows and an all-scope remainder over seeded random rows', () => {
    for (const seed of [7, 99]) {
      const rnd = mulberry32(seed)
      const cats = ['Food', 'Fun', 'Home']
      const cs: AskCardRow[] = Array.from({ length: 120 }, () =>
        card(Math.round((rnd() * 500 - 20) * 100) / 100, cats[Math.floor(rnd() * 3)], `SHOP${Math.floor(rnd() * 8)}`, rnd() < 0.5 ? '2030-01-15' : '2030-02-15')
      )
      const bs: AskBankRow[] = [
        ...Array.from({ length: 30 }, () =>
          bank({ debit: Math.round(rnd() * 80000) / 100, date: rnd() < 0.5 ? '2030-01-09' : '2030-02-09', category: cats[Math.floor(rnd() * 3)], merchant: `b${Math.floor(rnd() * 4)}`, description: 'X' })
        ),
        // payments larger than the charges billed: the rest is the CARD_ITEM_NAME remainder in all scope
        ...Array.from({ length: 6 }, () =>
          bank({ debit: 20000 + Math.round(rnd() * 100000) / 100, date: rnd() < 0.5 ? '2030-01-10' : '2030-02-10', category: CARD_PAYMENT_CATEGORY, isCardPayment: true, merchant: `card${Math.floor(rnd() * 2)}`, description: 'CARDCO' })
        ),
      ]
      const data = rows(bs, cs)
      for (const scope of ['all', 'bank', 'cards'] as Scope[]) {
        const c = comparePeriods(data, { a: A, b: B, scope, kind: 'expense' })
        expectIdentities(c)
        expect(c.annotations.some(a => a.category === CARD_ITEM_NAME || a.category === CARD_PAYMENT_CATEGORY)).toBe(false)
      }
    }
  })

  it('never annotates a card payment as a one-off or a new/gone merchant, in any scope', () => {
    const data = rows(
      [
        bank({ debit: 4000, date: '2030-02-06', category: CARD_PAYMENT_CATEGORY, isCardPayment: true, merchant: 'cardco', description: 'CARDCO' }),
        bank({ debit: 2500, date: '2030-01-06', category: CARD_PAYMENT_CATEGORY, isCardPayment: true, merchant: 'oldcardco', description: 'OLDCARDCO' }),
        // the user filed a card payment under another category: still a card payment
        bank({ debit: 3500, date: '2030-02-07', category: 'Other', isCardPayment: true, merchant: 'othercard', description: 'OTHERCARD' }),
        bank({ debit: 900, date: '2030-02-08', category: 'Home', merchant: 'realco', description: 'REALCO' }),
      ],
      [card(1000, 'Food', 'SHOPCO', '2030-02-02')]
    )
    for (const scope of ['all', 'bank', 'cards'] as Scope[]) {
      const c = comparePeriods(data, { a: A, b: B, scope, kind: 'expense' })
      const merchants = c.annotations.map(a => a.merchant)
      expect(merchants).not.toContain('CARDCO')
      expect(merchants).not.toContain('OLDCARDCO')
      expect(merchants).not.toContain('OTHERCARD')
      expectIdentities(c)
    }
    // real rows are still annotated in bank scope
    const bankC = comparePeriods(data, { a: A, b: B, scope: 'bank', kind: 'expense' })
    expect(bankC.annotations.map(a => a.merchant)).toContain('REALCO')
  })

  it('annotates new and gone merchants in their category', () => {
    const data = rows([], [
      card(800, 'Fun', 'OLDCO', '2030-01-05'),
      card(900, 'Food', 'NEWCO', '2030-02-05'),
      card(50, 'Food', 'TINYCO', '2030-02-06'),
      card(100, 'Food', 'KEEPCO', '2030-01-06'),
      card(100, 'Food', 'KEEPCO', '2030-02-06'),
    ])
    const c = comparePeriods(data, { a: A, b: B, scope: 'cards', kind: 'expense' })
    expect(c.annotations).toContainEqual({ kind: 'new_merchant', category: 'Food', merchant: 'NEWCO', amount: 900 })
    expect(c.annotations).toContainEqual({ kind: 'gone_merchant', category: 'Fun', merchant: 'OLDCO', amount: 800 })
    expect(c.annotations.some(a => a.merchant === 'TINYCO' || a.merchant === 'KEEPCO')).toBe(false)
  })

  it('annotates an instalment that ended and one that started', () => {
    const data = rows([], [
      card(250, 'Home', 'SOFACO', '2030-01-05', { isInstallment: true }),
      card(120, 'Fun', 'TVCO', '2030-02-05', { isInstallment: true }),
    ])
    const c = comparePeriods(data, { a: A, b: B, scope: 'cards', kind: 'expense' })
    expect(c.annotations).toContainEqual({ kind: 'installment_ended', category: 'Home', merchant: 'SOFACO', amount: 250 })
    expect(c.annotations).toContainEqual({ kind: 'installment_started', category: 'Fun', merchant: 'TVCO', amount: 120 })
  })

  it('flags large one-offs: at least 300, at least 3x the usual, max 5', () => {
    const data = rows([], [
      card(100, 'Home', 'SHOPCO', '2030-01-03'),
      card(110, 'Home', 'SHOPCO', '2030-01-04'),
      card(90, 'Home', 'SHOPCO', '2030-01-05'),
      card(400, 'Home', 'SHOPCO', '2030-02-03'),
      card(150, 'Home', 'SHOPCO', '2030-02-04'),
      card(250, 'Fun', 'CHEAPCO', '2030-02-05'),
      card(700, 'Fun', 'BRANDNEW', '2030-02-06'),
    ])
    const c = comparePeriods(data, { a: A, b: B, scope: 'cards', kind: 'expense' })
    const big = c.annotations.filter(a => a.kind === 'large_one_off')
    expect(big).toEqual([
      { kind: 'large_one_off', category: 'Fun', merchant: 'BRANDNEW', amount: 700, date: '2030-02-06' },
      { kind: 'large_one_off', category: 'Home', merchant: 'SHOPCO', amount: 400, date: '2030-02-03' },
    ])
  })

  it('caps annotations at 15, biggest first', () => {
    const cs = Array.from({ length: 30 }, (_, i) => card(100 + i, 'Food', `NEW${i}`, '2030-02-05'))
    const c = comparePeriods(rows([], cs), { a: A, b: B, scope: 'cards', kind: 'expense' })
    expect(c.annotations).toHaveLength(15)
    const amounts = c.annotations.map(a => a.amount)
    expect(amounts).toEqual([...amounts].sort((x, y) => y - x))
  })

  it('shows the most frequent spelling and masks long numbers', () => {
    const data = rows([], [
      card(200, 'Food', 'shop co', '2030-01-05', { merchant: 'shopco' }),
      card(200, 'Food', 'SHOP CO 123456789', '2030-02-05', { merchant: 'shopco' }),
      card(200, 'Food', 'SHOP CO 123456789', '2030-02-06', { merchant: 'shopco' }),
    ])
    const c = comparePeriods(data, { a: A, b: B, scope: 'cards', kind: 'expense' })
    expect(c.categories[0].merchants[0].name).toBe('SHOP CO ••••')
  })

  it('keeps top 5 merchants and the rest in other', () => {
    const cs = Array.from({ length: 8 }, (_, i) => card(10 * (i + 1), 'Food', `M${i}`, '2030-02-05'))
    const c = comparePeriods(rows([], cs), { a: A, b: B, scope: 'cards', kind: 'expense' })
    const food = c.categories[0]
    expect(food.merchants).toHaveLength(5)
    expect(food.other).toBe(10 + 20 + 30)
    expectIdentities(c)
  })

  it('handles an empty period A: zeros, everything new, a note', () => {
    const data = rows([], [card(500, 'Food', 'SHOPCO', '2030-02-05')])
    const c = comparePeriods(data, { a: { from: '2029-11', to: '2029-11' }, b: B, scope: 'cards', kind: 'expense' })
    expect(c.a.total).toBe(0)
    expect(c.delta).toBe(500)
    expect(c.annotations.map(a => a.kind)).toContain('new_merchant')
    expect(c.notes.some(n => n.includes('Period A'))).toBe(true)
    expectIdentities(c)
  })

  it('income on cards is empty with a note', () => {
    const c = comparePeriods(rows([], [card(500, 'Food', 'SHOPCO', '2030-02-05')]), { a: A, b: B, scope: 'cards', kind: 'income' })
    expect(c.delta).toBe(0)
    expect(c.categories).toEqual([])
    expect(c.notes.length).toBeGreaterThan(0)
  })
})
