/**
 * Totals over the three scopes (ENG-82). Pure: works on AskRows, all sums in integer agorot.
 *
 * - bank:  bank debits / credits; card-payment rows included (under CARD_PAYMENT_CATEGORY).
 * - cards: card charges by billing month, all expense (cards have no income).
 * - all:   household cash flow: bank rows without the card payments, plus every card charge billed
 *          that month (by its own category), plus whatever the bank paid beyond what was billed
 *          under CARD_ITEM_NAME. Income is the bank's credits.
 */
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
