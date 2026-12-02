/** Tool functions over the totals (ENG-82): the MCP adapter calls these. Plain JSON out, shekels. */
import { getMissingStatements } from '@/lib/db/missing-statements'
import { loadRows } from './rows'
import { categoryTotals, monthTotals } from './totals'
import { periodNotes } from './notes'
import { comparePeriods } from './compare'
import { AskInputError, assertRange, assertScope, fromAgorot, monthIndex, monthFromIndex, MAX_RANGE_MONTHS, monthsBetween, type MonthRange, type Scope } from './types'

export const CATEGORY_CAP = 40
export const OTHER_CATEGORY = 'אחר'

export interface CategoryItem {
  name: string
  /** agorot */
  amount: number
  compareAmount?: number
}

/**
 * Top `cap` categories by amount, the rest folded into "אחר" so the total still adds up.
 * Amounts in agorot. With `compare`, the compare amounts fold the same way.
 */
export function categoryRowsToList(
  main: Map<string, number>,
  cap: number,
  compare?: Map<string, number>
): { items: CategoryItem[]; truncated: boolean } {
  const names = new Set([...main.keys(), ...(compare?.keys() ?? [])])
  const all: CategoryItem[] = [...names].map(name => ({
    name,
    amount: main.get(name) ?? 0,
    ...(compare ? { compareAmount: compare.get(name) ?? 0 } : {}),
  }))
  all.sort((a, b) => b.amount - a.amount || (b.compareAmount ?? 0) - (a.compareAmount ?? 0) || a.name.localeCompare(b.name))
  if (all.length <= cap) return { items: all, truncated: false }
  const top = all.slice(0, cap)
  const rest = all.slice(cap)
  const other = top.find(i => i.name === OTHER_CATEGORY) ?? (top.push({ name: OTHER_CATEGORY, amount: 0, ...(compare ? { compareAmount: 0 } : {}) }), top[top.length - 1])
  for (const r of rest) {
    other.amount += r.amount
    if (compare) other.compareAmount = (other.compareAmount ?? 0) + (r.compareAmount ?? 0)
  }
  return { items: top, truncated: true }
}

const unique = (xs: string[]) => [...new Set(xs)]

export async function monthlyTotalsTool(input: { from: string; to: string; scope: Scope }) {
  const range = assertRange(input.from, input.to)
  const scope = assertScope(input.scope)
  const [rows, missing] = await Promise.all([loadRows(range), getMissingStatements()])
  let income = 0
  let expense = 0
  const months = monthsBetween(range).map(month => {
    const t = monthTotals(rows, scope, month)
    income += t.income
    expense += t.expense
    return { month, income: fromAgorot(t.income), expense: fromAgorot(t.expense), net: fromAgorot(t.net) }
  })
  return {
    scope,
    months,
    total: { income: fromAgorot(income), expense: fromAgorot(expense), net: fromAgorot(income - expense) },
    notes: periodNotes(range, rows, missing, scope),
  }
}

export interface SpendingByCategoryInput {
  from: string
  to: string
  scope: Scope
  compare_from?: string
  compare_to?: string
  kind?: 'expense' | 'income'
}

export async function spendingByCategoryTool(input: SpendingByCategoryInput) {
  const range = assertRange(input.from, input.to)
  const scope = assertScope(input.scope)
  const kind = input.kind ?? 'expense'
  if (kind !== 'expense' && kind !== 'income') {
    throw new AskInputError("kind must be 'expense' or 'income'")
  }
  let compareRange: MonthRange | undefined
  if (input.compare_from !== undefined || input.compare_to !== undefined) {
    if (input.compare_from === undefined || input.compare_to === undefined) {
      throw new AskInputError('compare_from and compare_to go together')
    }
    compareRange = assertRange(input.compare_from, input.compare_to)
  }

  const missing = await getMissingStatements()
  const rows = await loadRows(range)
  const notes = periodNotes(range, rows, missing, scope)
  const emptyCards = scope === 'cards' && kind === 'income'
  if (emptyCards) notes.push('Cards have no income, so the list is empty')

  const main = emptyCards ? new Map<string, number>() : categoryTotals(rows, scope, range, kind)
  let compare: Map<string, number> | undefined
  if (compareRange) {
    const cmpRows = await loadRows(compareRange)
    compare = emptyCards ? new Map() : categoryTotals(cmpRows, scope, compareRange, kind)
    notes.push(...periodNotes(compareRange, cmpRows, missing, scope).map(n => `Comparison period: ${n}`))
  }

  const { items, truncated } = categoryRowsToList(main, CATEGORY_CAP, compare)
  const total = [...main.values()].reduce((a, b) => a + b, 0)
  const compareTotal = compare ? [...compare.values()].reduce((a, b) => a + b, 0) : undefined
  return {
    scope,
    kind,
    period: range,
    ...(compareRange ? { comparePeriod: compareRange } : {}),
    categories: items.map(i => ({
      name: i.name,
      amount: fromAgorot(i.amount),
      ...(compare ? { compareAmount: fromAgorot(i.compareAmount ?? 0), delta: fromAgorot(i.amount - (i.compareAmount ?? 0)) } : {}),
    })),
    total: fromAgorot(total),
    ...(compareTotal !== undefined ? { compareTotal: fromAgorot(compareTotal) } : {}),
    truncated,
    notes: unique(notes),
  }
}

export interface ComparePeriodsInput {
  a_from: string
  a_to: string
  b_from: string
  b_to: string
  scope: Scope
  kind?: 'expense' | 'income'
}

export async function comparePeriodsTool(input: ComparePeriodsInput) {
  const a = assertRange(input.a_from, input.a_to)
  const b = assertRange(input.b_from, input.b_to)
  const scope = assertScope(input.scope)
  const kind = input.kind ?? 'expense'
  if (kind !== 'expense' && kind !== 'income') throw new AskInputError("kind must be 'expense' or 'income'")
  const first = Math.min(monthIndex(a.from), monthIndex(b.from))
  const last = Math.max(monthIndex(a.to), monthIndex(b.to))
  if (last - first + 1 > MAX_RANGE_MONTHS) throw new AskInputError(`the two periods together span at most ${MAX_RANGE_MONTHS} months`)
  const union: MonthRange = { from: monthFromIndex(first), to: monthFromIndex(last) }

  const [rows, missing] = await Promise.all([loadRows(union), getMissingStatements()])
  const result = comparePeriods(rows, { a, b, scope, kind })
  const notes = [
    ...result.notes,
    ...periodNotes(a, rows, missing, scope).map(n => `Period A: ${n}`),
    ...periodNotes(b, rows, missing, scope).map(n => `Period B: ${n}`),
  ]
  return { ...result, notes: unique(notes) }
}
