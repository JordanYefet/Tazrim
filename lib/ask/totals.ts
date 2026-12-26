/**
 * Totals over the three scopes (ENG-82). Pure: works on AskRows, all sums in integer agorot.
 *
 * - bank:  bank debits / credits; card-payment rows included (under CARD_PAYMENT_CATEGORY).
 * - cards: card charges by billing month, all expense (cards have no income).
 * - all:   household cash flow: bank rows without the card payments, plus every card charge billed
 *          that month (by its own category), plus whatever the bank paid beyond what was billed
 *          under CARD_ITEM_NAME. Income is the bank's credits.
 */
import { monthlyAverage } from '@/lib/insights/account-overview'
import { finishedMonths } from '@/lib/insights/month-progress'
import { CARD_ITEM_NAME } from '@/lib/insights/projection'
import { monthsBetween, toAgorot, type AskRows, type MonthRange, type Scope } from './types'

export interface Totals {
  income: number
  expense: number
  net: number
}

export interface MonthBuckets {
  income: Map<string, number>
  expense: Map<string, number>
  /** What the bank paid the card companies this month, and what the cards billed (agorot; all scope notes use them) */
  cardPaid: number
  billed: number
}

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
const monthOf = (year: number, m: number) => `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}`
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)

/** Rows of a month, grouped for a scope */
export function monthBuckets(rows: AskRows, scope: Scope, month: string): MonthBuckets {
  const out: MonthBuckets = { income: new Map(), expense: new Map(), cardPaid: 0, billed: 0 }
  for (const r of rows.bank) {
    if (r.date.slice(0, 7) !== month) continue
    const debit = toAgorot(r.debit)
    const credit = toAgorot(r.credit)
    if (r.isCardPayment) out.cardPaid += debit
    if (scope === 'cards') continue
    if (credit) add(out.income, r.category, credit)
    if (debit && !(scope === 'all' && r.isCardPayment)) add(out.expense, r.category, debit)
  }
  for (const c of rows.cards) {
    if (c.billingDate.slice(0, 7) !== month) continue
    const amount = toAgorot(c.amount)
    out.billed += amount
    if (scope !== 'bank') add(out.expense, c.category, amount)
  }
  // A month whose cards net to a refund explains nothing of the payment, never more than zero
  if (scope === 'all' && out.cardPaid > Math.max(0, out.billed)) add(out.expense, CARD_ITEM_NAME, out.cardPaid - Math.max(0, out.billed))
  if (scope === 'cards') out.cardPaid = 0
  return out
}

export function monthTotals(rows: AskRows, scope: Scope, month: string): Totals {
  const b = monthBuckets(rows, scope, month)
  const income = sum(b.income)
  const expense = sum(b.expense)
  return { income, expense, net: income - expense }
}

export function categoryTotals(rows: AskRows, scope: Scope, range: MonthRange, kind: 'expense' | 'income'): Map<string, number> {
  const out = new Map<string, number>()
  for (const month of monthsBetween(range)) {
    for (const [name, v] of monthBuckets(rows, scope, month)[kind]) add(out, name, v)
  }
  return out
}

export interface YearAverages {
  /** The months the averages divide by, YYYY-MM: finished, with any amount of this kind in the scope */
  months: string[]
  /** Average per month of each category with rows in the year (agorot, not rounded) */
  byCategory: Map<string, number>
  /** Average per month of all the categories together (agorot, not rounded) */
  total: number
}

/**
 * Each category's average per month over a year, by the app's own rule (`monthlyAverage`): only finished
 * months, and only those with any amount in the scope. Every category divides by the same months, so a month
 * without spending in a category counts as 0. `rows` must cover the year; `now` is for tests.
 */
export function yearAverages(rows: AskRows, scope: Scope, year: number, kind: 'expense' | 'income', now: Date = new Date()): YearAverages {
  const totals: Record<number, number> = {}
  const categories = new Map<string, Record<number, number>>()
  for (const month of monthsBetween({ from: monthOf(year, 1), to: monthOf(year, 12) })) {
    const m = Number(month.slice(5, 7))
    const bucket = monthBuckets(rows, scope, month)[kind]
    totals[m] = sum(bucket)
    for (const [name, v] of bucket) categories.set(name, { ...categories.get(name), [m]: v })
  }
  const period = { year, now }
  return {
    months: Object.entries(finishedMonths(year, totals, now)).filter(([, v]) => v > 0).map(([m]) => monthOf(year, Number(m))),
    byCategory: new Map([...categories].map(([name, monthly]) => [name, monthlyAverage(monthly, totals, period)])),
    total: monthlyAverage(totals, totals, period),
  }
}
