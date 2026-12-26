import type { MissingStatement } from '@/lib/db/missing-statements'
import { fromAgorot, monthsBetween, monthIndex, type AskRows, type MonthRange, type Scope } from './types'
import { accountLabel } from './redact'
import { monthBuckets } from './totals'

const shekels = (agorot: number) => {
  const v = fromAgorot(agorot)
  return Number.isInteger(v) ? String(v) : v.toFixed(2)
}

/** The accounts of the scope that miss a statement in one of the `months` (YYYY-MM) */
export function missingStatementNotes(months: string[], missing: MissingStatement[], scope: Scope): string[] {
  const kinds = scope === 'bank' ? ['BANK'] : scope === 'cards' ? ['CREDIT_CARD'] : ['BANK', 'CREDIT_CARD']
  const notes: string[] = []
  for (const m of missing) {
    if (!kinds.includes(m.kind)) continue
    const hit = m.months.filter(x => months.includes(x))
    if (hit.length) notes.push(`${accountLabel({ displayName: m.displayName, kind: m.kind })} has no statement for ${hit.join(', ')}`)
  }
  return notes
}

/**
 * Plain-language notes that travel with a tool result: partial months, periods outside the data,
 * missing statements, and card charges the bank's payments do not explain.
 */
export function periodNotes(range: MonthRange, rows: AskRows, missing: MissingStatement[], scope: Scope = 'all'): string[] {
  const notes: string[] = []
  const first = rows.earliestDataDate
  // Cards count by billing month, so their data reaches as far as the latest billing date
  const last = scope === 'cards' ? (rows.latestCardBillingDate ?? rows.latestDataDate) : rows.latestDataDate
  if (!first || !last) {
    notes.push('There is no data in Tazrim yet')
  } else {
    const firstMonth = first.slice(0, 7)
    const lastMonth = last.slice(0, 7)
    if (monthIndex(range.from) < monthIndex(firstMonth)) notes.push(`No data before ${firstMonth}`)
    if (range.to === lastMonth) notes.push(`${lastMonth} is still in progress (data up to ${last})`)
    else if (monthIndex(range.to) > monthIndex(lastMonth)) notes.push(`No data after ${last}`)
  }

  notes.push(...missingStatementNotes(monthsBetween(range), missing, scope))

  if (scope === 'all') {
    for (const month of monthsBetween(range)) {
      const b = monthBuckets(rows, 'all', month)
      if (b.billed > b.cardPaid) {
        notes.push(
          `In ${month} the card charges billed (₪${shekels(b.billed)}) are more than the bank's card payments (₪${shekels(b.cardPaid)}): a card may be paid from an account Tazrim doesn't have`
        )
      }
    }
  }
  return notes
}
