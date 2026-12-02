/** Tool functions over lists (ENG-82): search, recurring series, unusual transactions. Plain JSON out, shekels. */
import { listAccounts } from '@/lib/db/accounts'
import { searchTransactions } from '@/lib/db/search'
import { MAX_LIMIT } from '@/lib/search/query'
import { getRecurringSeries } from '@/lib/db/recurring'
import { getUnusualTransactions, latestTransactionDate } from '@/lib/db/unusual'
import type { UnusualFlag } from '@/lib/insights/unusual'
import { accountLabel, maskCardDigits, maskLongNumbers } from './redact'
import { AskInputError, fromAgorot, toAgorot } from './types'

export const SEARCH_DEFAULT_LIMIT = 50
export const RECURRING_CAP = 100
export const UNUSUAL_CAP = 50
const SIGN_NOTE = 'amount: positive = money out, negative = money in'
const TRANSFER_NOTE = 'rows with transfer: true are moves between your own accounts and count in no total'
const CARD_DATE_NOTE = 'card rows are dated by purchase date; totals count card charges in their billing month'

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const money = (x: number) => fromAgorot(toAgorot(x))

export function assertDate(value: unknown, field: string): string {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    if (ymd(d) === value) return value as string
  }
  throw new AskInputError(`${field} must be a date as YYYY-MM-DD (got ${JSON.stringify(value)})`)
}

function assertDates(from?: string, to?: string) {
  const f = from === undefined ? undefined : assertDate(from, 'from')
  const t = to === undefined ? undefined : assertDate(to, 'to')
  if (f && t && f > t) throw new AskInputError(`from (${f}) is after to (${t})`)
  return { from: f, to: t }
}

interface AccountInfo {
  id: string
  displayName: string
  label: string
  cardLastFour: string | null
}

async function loadAccounts(): Promise<AccountInfo[]> {
  const accounts = await listAccounts({ includeArchived: true })
  return accounts.map(a => ({ id: a.id, displayName: a.displayName, label: accountLabel({ displayName: a.displayName, cardLastFour: a.cardLastFour, kind: a.kind === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'BANK' }), cardLastFour: a.cardLastFour }))
}

/** A description or merchant name as it leaves: the cards' last fours and long numbers masked */
const tidy = (text: string, accounts: AccountInfo[]) => maskLongNumbers(maskCardDigits(text, accounts.map(a => a.cardLastFour).filter((x): x is string => !!x)))

const norm = (s: string) => s.trim().toLowerCase()

export interface SearchTransactionsInput {
  text?: string
  from?: string
  to?: string
  accounts?: string[]
  categories?: string[]
  min_amount?: number
  max_amount?: number
  limit?: number
}

export async function searchTransactionsTool(input: SearchTransactionsInput) {
  const limit = input.limit ?? SEARCH_DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new AskInputError(`limit must be a whole number from 1 to ${MAX_LIMIT} (got ${JSON.stringify(input.limit)})`)
  }
  const { from, to } = assertDates(input.from, input.to)
  for (const [field, v] of [['min_amount', input.min_amount], ['max_amount', input.max_amount]] as const) {
    if (v !== undefined && !Number.isFinite(v)) throw new AskInputError(`${field} must be a number`)
  }
  if (input.min_amount !== undefined && input.max_amount !== undefined && input.min_amount > input.max_amount) {
    throw new AskInputError(`min_amount (${input.min_amount}) is above max_amount (${input.max_amount})`)
  }

  const accounts = await loadAccounts()
  let accountIds: string[] | undefined
  if (input.accounts?.length) {
    accountIds = []
    for (const name of input.accounts) {
      const n = norm(name)
      const hits = accounts.filter(a => norm(a.label) === n || norm(a.displayName) === n)
      if (!hits.length) {
        const known = [...new Set(accounts.map(a => a.label))].join(', ')
        throw new AskInputError(`Unknown account ${JSON.stringify(name)}. Known accounts: ${known}`)
      }
      accountIds.push(...hits.map(a => a.id))
    }
  }

  const hasMin = input.min_amount !== undefined
  const hasMax = input.max_amount !== undefined
  const text = input.text?.trim()
  const filtered = Boolean(text || from || to || accountIds || input.categories?.length || hasMin || hasMax)
  const page = await searchTransactions({
    ...(text ? { text } : {}),
    // The search needs at least one criterion; "no filter" means the newest rows
    ...(from || !filtered ? { from: from ?? '1900-01-01' } : {}),
    ...(to ? { to } : {}),
    ...(accountIds ? { accountIds } : {}),
    ...(input.categories?.length ? { categories: input.categories } : {}),
    ...(hasMin || hasMax ? { amount: { ...(hasMin ? { min: input.min_amount } : {}), ...(hasMax ? { max: input.max_amount } : {}) } } : {}),
    includeIgnored: false,
    limit,
  })

  const labels = new Map(accounts.map(a => [a.id, a.label]))
  const rows = page.results.map(r => ({
    date: r.date,
    account: labels.get(r.accountId) ?? '',
    description: tidy(r.description, accounts),
    amount: money(r.amount),
    category: r.category ?? null,
    source: r.source,
    transfer: Boolean(r.transfer),
  }))
  const truncated = page.total > rows.length
  const notes = [SIGN_NOTE, TRANSFER_NOTE, CARD_DATE_NOTE]
  if (truncated) notes.push(`Showing the newest ${rows.length} of ${page.total} matching rows; narrow the search to see the rest`)
  return { rows, total: page.total, truncated, notes }
}

export async function listRecurringTool(input: { include_inactive?: boolean }) {
  const [overview, accounts] = await Promise.all([getRecurringSeries(), loadAccounts()])
  const labels = new Map(accounts.map(a => [a.id, a.label]))
  const kept = overview.series
    .filter(s => s.status !== 'dismissed' && !s.isCardPayment && (input.include_inactive || s.active))
    .map(s => {
      const p = s.priceIncrease
      return {
        monthly: s.monthlyAmount,
        item: {
          name: tidy(s.name, accounts),
          source: s.source,
          account: s.accountId ? (labels.get(s.accountId) ?? null) : null,
          category: s.category,
          cadence: s.cadence,
          latestAmount: money(s.latestAmount),
          previousAmount: p ? money(p.from) : null,
          change: p ? fromAgorot(toAgorot(p.to) - toAgorot(p.from)) : null,
          changedSince: p ? p.since : null,
          nextDate: s.nextDate,
          active: s.active,
          installment: s.isInstallment,
          manual: Boolean(s.manual),
          confirmed: s.status === 'confirmed',
        },
      }
    })
  kept.sort((a, b) => {
    const ac = a.item.change
    const bc = b.item.change
    if ((ac !== null) !== (bc !== null)) return ac !== null ? -1 : 1
    if (ac !== null && bc !== null && ac !== bc) return bc - ac
    return b.monthly - a.monthly
  })
  const series = kept.slice(0, RECURRING_CAP).map(k => k.item)
  const notes = ['Amounts are per charge, in the series cadence; sorted with price changes first']
  const truncated = kept.length > series.length
  if (truncated) notes.push(`Showing ${series.length} of ${kept.length} series`)
  if (!input.include_inactive) notes.push('Series that stopped charging are left out (include_inactive: true to see them)')
  return { series, priceChanges: kept.filter(k => k.item.change !== null).length, truncated, notes }
}

const reasonOf = (f: UnusualFlag): string => {
  switch (f.reason) {
    case 'merchant_outlier':
      return `about ${f.ratio.toFixed(1)}x the usual amount at this merchant`
    case 'category_outlier':
      return `about ${f.ratio.toFixed(1)}x the usual amount in this category`
    case 'possible_duplicate':
      return f.daysApart === 0 ? 'possible duplicate of a same-day charge' : `possible duplicate of a charge ${f.daysApart} day(s) earlier`
    default:
      return String((f as { reason: string }).reason)
  }
}

export async function listUnusualTool(input: { from?: string; to?: string }) {
  const { from, to } = assertDates(input.from, input.to)
  let since = from
  let until = to
  const notes = [SIGN_NOTE]
  if (!since && !until) {
    const latest = await latestTransactionDate()
    if (!latest) return { rows: [], truncated: false, notes: ['There is no data in Tazrim yet'] }
    since = ymd(new Date(latest.getFullYear(), latest.getMonth() - 2, 1))
    until = ymd(new Date(latest.getFullYear(), latest.getMonth() + 1, 0))
    notes.push(`No range given: the last 3 months of data (${since.slice(0, 7)} to ${until.slice(0, 7)})`)
  }
  // Like the app: a recurring charge's normal amount is never unusual (duplicates still are)
  const [flagged, accounts] = await Promise.all([
    getRecurringSeries().then(r =>
      getUnusualTransactions({ ...(since ? { since } : {}), ...(until ? { until } : {}), recurring: { ids: r.transactionIds } })
    ),
    loadAccounts(),
  ])
  const labels = new Map(accounts.map(a => [a.id, a.label]))
  const rows = flagged.slice(0, UNUSUAL_CAP).map(u => ({
    date: u.date,
    account: u.accountId ? (labels.get(u.accountId) ?? '') : '',
    description: tidy(u.description, accounts),
    amount: money(u.amount),
    category: u.category,
    reasons: u.flags.map(reasonOf),
  }))
  const truncated = flagged.length > rows.length
  if (truncated) notes.push(`Showing the newest ${rows.length} of ${flagged.length} unusual transactions`)
  return { rows, truncated, notes }
}
