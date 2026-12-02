/** Shared types of the Ask Tazrim tool layer (ENG-82). */

export type Scope = 'all' | 'bank' | 'cards'
export const SCOPES: readonly Scope[] = ['all', 'bank', 'cards']

/** Months as `YYYY-MM`, both ends inclusive */
export interface MonthRange {
  from: string
  to: string
}

/** How an input value is shown back in an error message: JSON, at most 80 characters (then an ellipsis) */
export function echo(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > 80 ? `${text.slice(0, 80)}…` : text
}

export const toAgorot = (x: number) => Math.round(x * 100)
export const fromAgorot = (a: number) => a / 100

/** Bad tool input (bad month, from after to, range too long, unknown scope): the adapter turns it into a tool error. */
export class AskInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AskInputError'
  }
}

export interface AskBankRow {
  id: string
  accountId: string
  /** Local calendar date, YYYY-MM-DD */
  date: string
  debit: number
  credit: number
  /** bankRowCategory: the category, the card-payment bucket, or UNCATEGORIZED */
  category: string
  /** normalizeMerchant(description) */
  merchant: string
  description: string
  isCardPayment: boolean
}

export interface AskCardRow {
  id: string
  accountId: string
  /** Billing date, YYYY-MM-DD: the row counts in this month */
  billingDate: string
  /** chargedAmount; a refund is negative */
  amount: number
  /** categoryOverride ?? category, UNCATEGORIZED when blank */
  category: string
  merchant: string
  description: string
  isInstallment: boolean
}

export interface AskRows {
  bank: AskBankRow[]
  cards: AskCardRow[]
  /** Latest / earliest date of any counted row of an active account (whole database, not just the range) */
  latestDataDate: string | null
  earliestDataDate: string | null
  /** Latest billing date of any counted card row (whole database): the data bound of the `cards` scope, where rows count by billing month */
  latestCardBillingDate?: string | null
  /** The cardLastFour of every account: stripped from descriptions and merchant names that leave */
  lastFours?: string[]
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export function assertMonth(value: unknown, field: string): string {
  if (typeof value !== 'string' || !MONTH_RE.test(value)) {
    throw new AskInputError(`${field} must be a month as YYYY-MM (got ${echo(value)})`)
  }
  return value
}

export function assertScope(value: unknown): Scope {
  if (!SCOPES.includes(value as Scope)) {
    throw new AskInputError(`scope must be one of: ${SCOPES.join(', ')}`)
  }
  return value as Scope
}

export const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1
export const monthFromIndex = (i: number) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`

/** Every month from..to, inclusive */
export function monthsBetween(range: MonthRange): string[] {
  const out: string[] = []
  for (let i = monthIndex(range.from); i <= monthIndex(range.to); i++) out.push(monthFromIndex(i))
  return out
}

export const MAX_RANGE_MONTHS = 36

/** Validates a range: formats, from <= to, at most 36 months */
export function assertRange(from: unknown, to: unknown): MonthRange {
  const range = { from: assertMonth(from, 'from'), to: assertMonth(to, 'to') }
  if (monthIndex(range.from) > monthIndex(range.to)) throw new AskInputError('from must not be after to')
  if (monthIndex(range.to) - monthIndex(range.from) + 1 > MAX_RANGE_MONTHS) {
    throw new AskInputError(`the range is limited to ${MAX_RANGE_MONTHS} months`)
  }
  return range
}
