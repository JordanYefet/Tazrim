import { describe, expect, it } from 'vitest'
import { categoryTotals, monthTotals, yearAverages } from '../totals'
import { missingStatementNotes, periodNotes } from '../notes'
import { CARD_PAYMENT_CATEGORY } from '@/lib/insights/bank-categories'
import { CARD_ITEM_NAME } from '@/lib/insights/projection'
import type { AskBankRow, AskCardRow, AskRows } from '../types'

const bank = (over: Partial<AskBankRow> = {}): AskBankRow => ({
  id: Math.random().toString(),
  accountId: 'b1',
  date: '2030-03-10',
  debit: 0,
  credit: 0,
  category: 'Rent',
  merchant: 'rentco',
  description: 'RENTCO',
  isCardPayment: false,
  ...over,
})
const payment = (debit: number, date = '2030-03-10') =>
  bank({ debit, category: CARD_PAYMENT_CATEGORY, merchant: 'cardco', description: 'CARDCO', isCardPayment: true, date })
const card = (amount: number, category: string, billingDate = '2030-03-02'): AskCardRow => ({
  id: Math.random().toString(),
  accountId: 'c1',
  billingDate,
  amount,
  category,
  merchant: 'shopco',
  description: 'SHOPCO',
  isInstallment: false,
})
const rows = (b: AskBankRow[], c: AskCardRow[]): AskRows => ({
  bank: b,
  cards: c,
  latestDataDate: '2030-03-28',
  earliestDataDate: '2030-01-05',
})
const r = { from: '2030-03', to: '2030-03' }
const obj = (m: Map<string, number>) => Object.fromEntries(m)

describe('scope rules', () => {
  it('all counts a card payment once, by the card categories of the month', () => {
    const data = rows([bank({ debit: 2000 }), payment(1000), bank({ credit: 9000, category: 'Salary' })], [card(600, 'Food'), card(400, 'Fun')])
    expect(monthTotals(data, 'all', '2030-03')).toEqual({ income: 900000, expense: 300000, net: 600000 })
    expect(obj(categoryTotals(data, 'all', r, 'expense'))).toEqual({ Rent: 200000, Food: 60000, Fun: 40000 })
  })

  it('bank keeps the card payment under its own bucket; cards ignore the bank', () => {
    const data = rows([bank({ debit: 2000 }), payment(1000)], [card(600, 'Food'), card(400, 'Fun')])
    expect(monthTotals(data, 'bank', '2030-03').expense).toBe(300000)
    expect(obj(categoryTotals(data, 'bank', r, 'expense'))).toEqual({ Rent: 200000, [CARD_PAYMENT_CATEGORY]: 100000 })
    expect(monthTotals(data, 'cards', '2030-03')).toEqual({ income: 0, expense: 100000, net: -100000 })
  })

  it('billed above paid: all shows every charge, no negative remainder, and a note', () => {
    const data = rows([bank({ debit: 2000 }), payment(1000)], [card(700, 'Food'), card(500, 'Fun')])
    expect(monthTotals(data, 'all', '2030-03').expense).toBe(200000 + 120000)
    expect(categoryTotals(data, 'all', r, 'expense').has(CARD_ITEM_NAME)).toBe(false)
    const notes = periodNotes(r, data, [], 'all')
    expect(notes.some(n => n.includes('card charges billed (₪1200)') && n.includes("bank's card payments (₪1000)"))).toBe(true)
  })

  it('paid above billed: the rest goes under the cards item', () => {
    const data = rows([payment(1000)], [card(700, 'Food')])
    expect(obj(categoryTotals(data, 'all', r, 'expense'))).toEqual({ Food: 70000, [CARD_ITEM_NAME]: 30000 })
    expect(monthTotals(data, 'all', '2030-03').expense).toBe(100000)
    expect(periodNotes(r, data, [], 'all').some(n => n.includes('more than'))).toBe(false)
  })

  it('a refund lowers its card category and never makes the unexplained part negative', () => {
    const data = rows([payment(1000)], [card(700, 'Food'), card(-50, 'Food')])
    expect(obj(categoryTotals(data, 'all', r, 'expense'))).toEqual({ Food: 65000, [CARD_ITEM_NAME]: 35000 })
    const refundOnly = rows([], [card(-50, 'Food')])
    expect(monthTotals(refundOnly, 'cards', '2030-03').expense).toBe(-5000)
    expect(obj(categoryTotals(refundOnly, 'all', r, 'expense'))).toEqual({ Food: -5000 })
  })

  it('cards by billing month, income kind is empty for cards, all income is bank credits', () => {
    const data = rows([bank({ credit: 500, category: 'Salary' })], [card(100, 'Food', '2030-04-02')])
    expect(monthTotals(data, 'cards', '2030-03').expense).toBe(0)
    expect(monthTotals(data, 'cards', '2030-04').expense).toBe(10000)
    expect(categoryTotals(data, 'cards', r, 'income').size).toBe(0)
    expect(obj(categoryTotals(data, 'all', r, 'income'))).toEqual({ Salary: 50000 })
  })

  it('a month with no rows is zeros', () => {
    expect(monthTotals(rows([], []), 'all', '2031-01')).toEqual({ income: 0, expense: 0, net: 0 })
    expect(categoryTotals(rows([], []), 'all', { from: '2031-01', to: '2031-02' }, 'expense').size).toBe(0)
  })

  it('ten rows of 0.01 add up to exactly 0.10', () => {
    const data = rows(Array.from({ length: 10 }, () => bank({ debit: 0.01 })), [])
    expect(monthTotals(data, 'bank', '2030-03').expense).toBe(10)
  })

  it('sums categories over a range', () => {
    const data = rows([bank({ debit: 10 }), bank({ debit: 20, date: '2030-04-01' }), bank({ debit: 5, date: '2030-05-01' })], [])
    expect(obj(categoryTotals(data, 'bank', { from: '2030-03', to: '2030-04' }, 'expense'))).toEqual({ Rent: 3000 })
  })
})

describe('yearAverages', () => {
  // January to March are finished, April is in progress
  const now = new Date('2030-04-15T09:00:00Z')

  it('divides by the finished months; a month without the category counts as 0', () => {
    const data = rows(
      [
        bank({ debit: 1000, date: '2030-01-05' }), bank({ debit: 1000, date: '2030-02-05' }), bank({ debit: 1000, date: '2030-03-05' }),
        bank({ debit: 1000, date: '2030-04-05' }),
        bank({ debit: 300, category: 'Garden', date: '2030-02-07' }),
      ],
      []
    )
    const a = yearAverages(data, 'bank', 2030, 'expense', now)
    expect(a.months).toEqual(['2030-01', '2030-02', '2030-03'])
    expect(obj(a.byCategory)).toEqual({ Rent: 100000, Garden: 10000 })
    expect(a.total).toBe(110000)
  })

  it('leaves out a finished month with nothing in the scope, for every category alike', () => {
    const data = rows([bank({ debit: 600, date: '2030-01-05' }), bank({ debit: 200, category: 'Garden', date: '2030-03-07' })], [])
    const a = yearAverages(data, 'bank', 2030, 'expense', now)
    expect(a.months).toEqual(['2030-01', '2030-03'])
    expect(obj(a.byCategory)).toEqual({ Rent: 30000, Garden: 10000 })
  })

  it('a past year counts all its months with data, and other years never mix in', () => {
    const data = rows([bank({ debit: 100, date: '2029-01-05' }), bank({ debit: 300, date: '2029-12-05' }), bank({ debit: 9999, date: '2030-01-05' })], [])
    expect(yearAverages(data, 'bank', 2029, 'expense', now)).toEqual({ months: ['2029-01', '2029-12'], byCategory: new Map([['Rent', 20000]]), total: 20000 })
  })

  it('follows the scope and the kind of the call', () => {
    const data = rows(
      [bank({ debit: 2000, date: '2030-03-05' }), payment(1000, '2030-03-10'), bank({ credit: 9000, category: 'Salary', date: '2030-03-01' })],
      [card(600, 'Food'), card(400, 'Fun')]
    )
    const of = (scope: 'all' | 'bank' | 'cards', kind: 'expense' | 'income' = 'expense') => obj(yearAverages(data, scope, 2030, kind, now).byCategory)
    expect(of('all')).toEqual({ Rent: 200000, Food: 60000, Fun: 40000 })
    expect(of('bank')).toEqual({ Rent: 200000, [CARD_PAYMENT_CATEGORY]: 100000 })
    expect(of('cards')).toEqual({ Food: 60000, Fun: 40000 })
    expect(of('all', 'income')).toEqual({ Salary: 900000 })
  })

  it('has no months before any month has finished', () => {
    const data = rows([bank({ debit: 100, date: '2030-01-05' })], [])
    expect(yearAverages(data, 'bank', 2030, 'expense', new Date('2030-01-20T09:00:00Z')).months).toEqual([])
  })
})

describe('missingStatementNotes', () => {
  it('names only the months asked about, for the accounts of the scope', () => {
    const missing = [{ accountId: 'b1', kind: 'BANK' as const, provider: 'leumi', displayName: 'Main bank', months: ['2030-02', '2030-03'] }]
    expect(missingStatementNotes(['2030-01', '2030-03'], missing, 'all')).toEqual([expect.stringMatching(/Main bank.* has no statement for 2030-03$/)])
    expect(missingStatementNotes(['2030-01'], missing, 'all')).toEqual([])
    expect(missingStatementNotes(['2030-03'], missing, 'cards')).toEqual([])
  })
})

describe('periodNotes', () => {
  const data = rows([bank({ debit: 1 })], [])
  it('flags a month still in progress', () => {
    expect(periodNotes({ from: '2030-02', to: '2030-03' }, data, [], 'bank')).toContain('2030-03 is still in progress (data up to 2030-03-28)')
  })
  it('flags periods outside the data without throwing', () => {
    const n = periodNotes({ from: '2029-11', to: '2030-05' }, data, [], 'bank')
    expect(n).toContain('No data before 2030-01')
    expect(n).toContain('No data after 2030-03-28')
    expect(periodNotes({ from: '2031-01', to: '2031-01' }, data, [], 'bank')).toContain('No data after 2030-03-28')
    expect(periodNotes(r, { bank: [], cards: [], latestDataDate: null, earliestDataDate: null }, [], 'all').length).toBeGreaterThan(0)
  })
  it('cards scope bounds the data by billing date, not purchase date', () => {
    // bought on 2030-03-20, billed on 2030-04-02: April is data in the cards scope, and still in progress, not "after the data"
    const withCards = { ...rows([bank({ debit: 1 })], [card(100, 'Food', '2030-04-02')]), latestDataDate: '2030-03-28', latestCardBillingDate: '2030-04-02' }
    const n = periodNotes({ from: '2030-04', to: '2030-04' }, withCards, [], 'cards')
    expect(n).toContain('2030-04 is still in progress (data up to 2030-04-02)')
    expect(n.some(x => x.startsWith('No data after'))).toBe(false)
    expect(periodNotes({ from: '2030-05', to: '2030-05' }, withCards, [], 'cards')).toContain('No data after 2030-04-02')
    // other scopes keep the latest transaction date
    expect(periodNotes({ from: '2030-04', to: '2030-04' }, withCards, [], 'bank')).toContain('No data after 2030-03-28')
  })
  it('lists missing statements overlapping the range', () => {
    const missing = [
      { accountId: 'b1', kind: 'BANK' as const, provider: 'leumi', displayName: 'Main bank', months: ['2030-02', '2030-09'] },
      { accountId: 'c1', kind: 'CREDIT_CARD' as const, provider: 'max', displayName: 'Card', months: ['2031-01'] },
    ]
    const n = periodNotes({ from: '2030-01', to: '2030-03' }, data, missing, 'bank')
    expect(n.filter(x => x.includes('Main bank'))).toHaveLength(1)
    expect(n.find(x => x.includes('Main bank'))).toContain('2030-02')
    expect(n.find(x => x.includes('2030-09'))).toBeUndefined()
    expect(n.some(x => x.includes('Card'))).toBe(false)
    expect(periodNotes({ from: '2030-01', to: '2030-03' }, data, missing, 'cards').some(x => x.includes('Main bank'))).toBe(false)
  })
})

describe('AskInputError echo', () => {
  it('caps what it echoes of the input at 80 characters', async () => {
    const { assertMonth, echo } = await import('../types')
    const long = 'x'.repeat(500)
    expect(echo(long).length).toBeLessThanOrEqual(81)
    expect(echo('2030-1')).toBe('"2030-1"')
    try {
      assertMonth(long, 'from')
    } catch (e) {
      expect((e as Error).message).not.toContain('x'.repeat(81))
      expect((e as Error).message.length).toBeLessThan(140)
    }
  })
})
