import { Prisma } from '@prisma/client'
import { prisma, type Db } from './client'
import type { ParsedBankTransaction } from '../parsers/types'
import { COUNTED_BANK_ROWS } from './bank-counts'
import { accountWhere, type AccountFilter } from './accounts'
import { getAliasMap } from './aliases'
import { nameMatch, type NameFilter } from './name-filter'
import { getBankTransferRules, transferRuleFor } from './bank-transfers'
import { getBankCategoryRules, ruleCategoryFor } from './bank-categories'
import { bankRowCategory, type BankDirection } from '../insights/bank-categories'
import { localDay } from '../upload/card-dedupe'
import { monthEndBalances } from '../insights/account-overview'
import { loadKeywordRules } from './keyword-rules'
import { listGenericDescriptions } from './generic-descriptions'
import { resolveRuleCategory } from '../insights/keyword-rules'

/** An uploaded bank row that was not imported because the account already has it. */
export interface SkippedBankRow {
  index: number
  /** YYYY-MM-DD */
  date: string
  description: string
  /** Debit as a positive amount, credit as a negative one */
  amount: number
  matched: { id: string; sourceFile: string }
}

/**
 * Inserts the rows into one bank account, skipping rows that account already
 * has. `db`: run inside a caller's transaction (re-import, ENG-65).
 */
export async function upsertBankTransactions(
  transactions: ParsedBankTransaction[],
  accountId: string,
  db: Db = prisma
): Promise<{ created: number; skipped: number; skippedRows: SkippedBankRow[] }> {
  const account = await db.account.findUniqueOrThrow({ where: { id: accountId } })
  const aliasMap = await getAliasMap(account.provider, db)
  const rules = await getBankCategoryRules(account.provider, db)
  const transferRules = await getBankTransferRules(account.provider, db)
  const keywordRules = await loadKeywordRules(db)
  const generic = new Set(await listGenericDescriptions(db))

  let created = 0
  let skipped = 0
  const skippedRows: SkippedBankRow[] = []

  for (const [index, tx] of transactions.entries()) {
    const existing = await db.bankTransaction.findFirst({
      where: {
        accountId,
        date: tx.date,
        originalDescription: tx.originalDescription,
        debit: tx.debit,
        credit: tx.credit,
      },
    })
    if (existing) {
      skipped++
      skippedRows.push({
        index,
        date: localDay(tx.date),
        description: tx.originalDescription,
        amount: tx.debit ? tx.debit : -tx.credit,
        matched: { id: existing.id, sourceFile: existing.sourceFile },
      })
      continue
    }

    const description = aliasMap.get(tx.originalDescription) ?? tx.originalDescription
    // A transfer rule (ENG-30): the row is a transfer, so it takes no category
    const transfer = transferRuleFor(transferRules, { ...tx, description })
    await db.bankTransaction.create({
      data: {
        accountId,
        date: tx.date,
        originalDescription: tx.originalDescription,
        description,
        // A category rule saved for this description and direction, else a contains-text rule's
        category: transfer
          ? null
          : resolveRuleCategory(
              { source: 'bank', ...tx, description, generic: generic.has(tx.originalDescription) },
              ruleCategoryFor(rules, { ...tx, description }),
              keywordRules
            ),
        ...(transfer ? { transfer: true, transferAccountId: transfer.transferAccountId } : {}),
        debit: tx.debit,
        credit: tx.credit,
        balance: tx.balance,
        note: tx.note,
        reference: tx.reference ?? '',
        sourceFile: tx.sourceFile,
      },
    })
    created++
  }

  return { created, skipped, skippedRows }
}

/** A transfer row's target account, for its label (ENG-30) */
const withTarget = { transferAccount: { select: { displayName: true } } } as const

/** `accountId` omitted = every bank account. */
export async function getBankTransactions(params: {
  accountId?: AccountFilter
  month?: number
  year?: number
  search?: string
  merchant?: string
  /** A category, or the uncategorized / card-payment bucket (lib/insights/bank-categories) */
  category?: string
  /** Only credits (IN) or only debits (OUT) */
  direction?: BankDirection
  showIgnored?: boolean
  take?: number
  skip?: number
}) {
  const where: Prisma.BankTransactionWhereInput = { ...accountWhere(params.accountId) }

  if (params.year) {
    const m = params.month
    where.date = {
      gte: new Date(params.year, m ? m - 1 : 0, 1),
      lte: m
        ? new Date(params.year, m, 0, 23, 59, 59)
        : new Date(params.year, 12, 0, 23, 59, 59),
    }
  }

  where.description = nameMatch(params)

  if (!params.showIgnored) {
    where.ignored = false
  }

  if (params.direction === 'IN') where.credit = { gt: 0 }
  if (params.direction === 'OUT') where.debit = { gt: 0 }

  if (params.category) {
    // A transfer is in no category bucket (ENG-30): the donut doesn't count it, so its slice doesn't list it
    where.transfer = false
    // The buckets depend on the card-payment patterns, so the category is
    // matched in JS over the period's rows (hundreds a year), then paged
    const rows = await prisma.bankTransaction.findMany({ where, orderBy: { date: 'desc' }, include: withTarget })
    const matching = rows.filter(r => bankRowCategory(r) === params.category)
    const start = params.skip ?? 0
    return matching.slice(start, params.take !== undefined ? start + params.take : undefined)
  }

  return prisma.bankTransaction.findMany({
    where,
    orderBy: { date: 'desc' },
    include: withTarget,
    ...(params.take !== undefined ? { take: params.take } : {}),
    ...(params.skip !== undefined ? { skip: params.skip } : {}),
  })
}

export async function updateBankTransaction(
  id: string,
  data: { description?: string; note?: string; ignored?: boolean }
) {
  // Hidden and transfer are exclusive (ENG-30): hiding a transfer takes the mark off
  const unmark = data.ignored ? { transfer: false, transferAccountId: null, transferManual: false } : {}
  return prisma.bankTransaction.update({ where: { id }, data: { ...data, ...unmark } })
}

/**
 * One account's balance at the end of each month of `year` that has rows, up
 * to `untilMonth` when given (ENG-57 sparkline). Ignored rows still carry the
 * bank's running balance, so they count.
 */
export async function getBankBalanceTrend(accountId: string, year: number, untilMonth?: number) {
  const rows = await prisma.bankTransaction.findMany({
    where: { accountId, date: { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59) } },
    orderBy: { date: 'asc' },
    select: { date: true, balance: true },
  })
  return monthEndBalances(rows, untilMonth)
}

/**
 * Every balance one account reported in the period (a year, or one month),
 * newest first, for the balance chart. Independent of the table's filters:
 * the balance belongs to the account, not to the rows shown. Ignored rows
 * still carry the bank's running balance, so they count.
 */
export async function getBankBalancePoints(accountId: string, year: number, month?: number) {
  const rows = await prisma.bankTransaction.findMany({
    where: {
      accountId,
      date: {
        gte: new Date(year, month ? month - 1 : 0, 1),
        lte: month ? new Date(year, month, 0, 23, 59, 59) : new Date(year, 12, 0, 23, 59, 59),
      },
    },
    orderBy: { date: 'desc' },
    select: { date: true, balance: true },
  })
  return rows.map(r => ({ date: r.date.toISOString(), balance: r.balance }))
}

/**
 * An account's last known balance before the period starts (undefined: no
 * rows earlier). Ignored rows still carry the bank's running balance.
 */
export async function getBankBalanceBefore(accountId: string, year: number, month?: number) {
  const row = await prisma.bankTransaction.findFirst({
    where: { accountId, date: { lt: new Date(year, month ? month - 1 : 0, 1) } },
    orderBy: { date: 'desc' },
    select: { balance: true },
  })
  return row?.balance
}

/**
 * An account's balance at the end of the period: its newest row up to then,
 * so an account idle in the period keeps its earlier balance (undefined: no
 * rows by then).
 */
export async function getBankBalanceAt(accountId: string, year: number, month?: number) {
  return (await getBankLatestAt(accountId, year, month))?.balance
}

/**
 * The same newest row up to the period's end, with its date: the account
 * page's balance, so a month without rows still shows the balance carried in.
 */
export async function getBankLatestAt(accountId: string, year: number, month?: number) {
  const row = await prisma.bankTransaction.findFirst({
    where: { accountId, date: { lte: month ? new Date(year, month, 0, 23, 59, 59) : new Date(year, 12, 0, 23, 59, 59) } },
    orderBy: { date: 'desc' },
    select: { balance: true, date: true },
  })
  return row ?? undefined
}

/**
 * Monthly income/expense; `accountId` omitted = every bank account. `filter`
 * narrows to a merchant or search, and to a category (or bucket) as the table does.
 */
export async function getBankMonthlySummary(
  year: number,
  accountId?: AccountFilter,
  filter: NameFilter & { category?: string } = {}
) {
  const txs = await prisma.bankTransaction.findMany({
    where: {
      ...accountWhere(accountId),
      ...COUNTED_BANK_ROWS,
      description: nameMatch(filter),
      date: { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59) },
    },
  })

  const monthly: Record<number, { income: number; expense: number }> = {}
  for (let m = 1; m <= 12; m++) monthly[m] = { income: 0, expense: 0 }

  for (const tx of txs) {
    // The buckets depend on the card-payment patterns, so matched in JS, as in getBankTransactions
    if (filter.category && bankRowCategory(tx) !== filter.category) continue
    const m = tx.date.getMonth() + 1
    monthly[m].income += tx.credit
    monthly[m].expense += tx.debit
  }

  return monthly
}
