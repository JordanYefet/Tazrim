/** Loads the counted rows of a month range for the Ask Tazrim tools (ENG-82). Read-only. */
import { prisma } from '@/lib/db/client'
import { COUNTED_BANK_ROWS } from '@/lib/db/bank-counts'
import { listAccountIds } from '@/lib/db/accounts'
import { bankRowCategory, isCardPaymentRow, UNCATEGORIZED } from '@/lib/insights/bank-categories'
import { isInstallmentType, normalizeMerchant } from '@/lib/insights/recurring'
import { monthIndex, type AskRows, type MonthRange } from './types'

// Local calendar date: dates are stored as local midnight
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function bounds(range: MonthRange) {
  const [fy, fm] = range.from.split('-').map(Number)
  const [ty, tm] = range.to.split('-').map(Number)
  return { gte: new Date(fy, fm - 1, 1), lt: new Date(ty, tm, 1) }
}

/** The card last fours of every account (archived too), to keep out of descriptions */
export async function cardLastFours(): Promise<string[]> {
  const rows = await prisma.account.findMany({ where: { cardLastFour: { not: null } }, select: { cardLastFour: true } })
  return rows.map(r => r.cardLastFour).filter((x): x is string => !!x)
}

/**
 * Counted rows of the non-archived accounts (as `getYearSummary`): bank rows by `date`, card rows by
 * `billingDate`, ignored rows and transfers left out. The data dates cover the whole database.
 */
export async function loadRows(range: MonthRange): Promise<AskRows> {
  if (monthIndex(range.from) > monthIndex(range.to)) return loadRows({ from: range.to, to: range.from })
  const when = bounds(range)
  const [bankIds, cardIds] = await Promise.all([listAccountIds({ kind: 'BANK' }), listAccountIds({ kind: 'CREDIT_CARD' })])
  const bankScope = { accountId: { in: bankIds }, ...COUNTED_BANK_ROWS }
  const cardScope = { accountId: { in: cardIds }, ignored: false }

  const [bank, cards, bankSpan, cardSpan, lastFours] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { ...bankScope, date: when },
      select: { id: true, accountId: true, date: true, debit: true, credit: true, category: true, description: true, originalDescription: true },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    }),
    prisma.creditCardTransaction.findMany({
      where: { ...cardScope, billingDate: when },
      select: {
        id: true, accountId: true, billingDate: true, chargedAmount: true, category: true, categoryOverride: true,
        merchantName: true, transactionType: true,
      },
      orderBy: [{ billingDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.bankTransaction.aggregate({ where: bankScope, _min: { date: true }, _max: { date: true } }),
    prisma.creditCardTransaction.aggregate({ where: cardScope, _min: { transactionDate: true }, _max: { transactionDate: true, billingDate: true } }),
    cardLastFours(),
  ])

  const dates = [bankSpan._min.date, cardSpan._min.transactionDate, bankSpan._max.date, cardSpan._max.transactionDate]
  const earliest = [dates[0], dates[1]].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0]
  const latest = [dates[2], dates[3]].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0]

  return {
    bank: bank.map(r => ({
      id: r.id,
      accountId: r.accountId,
      date: ymd(r.date),
      debit: r.debit,
      credit: r.credit,
      category: bankRowCategory(r),
      merchant: normalizeMerchant(r.description),
      description: r.description,
      isCardPayment: isCardPaymentRow(r),
    })),
    cards: cards.map(c => ({
      id: c.id,
      accountId: c.accountId,
      billingDate: ymd(c.billingDate),
      amount: c.chargedAmount,
      category: (c.categoryOverride ?? c.category).trim() || UNCATEGORIZED,
      merchant: normalizeMerchant(c.merchantName),
      description: c.merchantName,
      isInstallment: isInstallmentType(c.transactionType),
    })),
    latestDataDate: latest ? ymd(latest) : null,
    earliestDataDate: earliest ? ymd(earliest) : null,
    latestCardBillingDate: cardSpan._max.billingDate ? ymd(cardSpan._max.billingDate) : null,
    lastFours,
  }
}
