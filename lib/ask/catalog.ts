/** What Tazrim holds: accounts and categories, names only (ENG-82). */
import { prisma } from '@/lib/db/client'
import { listAccounts } from '@/lib/db/accounts'
import { getCategories } from '@/lib/db/categories'
import { ymd } from './rows'
import { accountLabel } from './redact'

export interface AccountInfo {
  name: string
  kind: 'bank' | 'card'
  dataFrom: string | null
  dataTo: string | null
  lastSync: string | null
  archived: boolean
}

export async function listAccountsTool(): Promise<{ accounts: AccountInfo[]; notes: string[] }> {
  const [accounts, bankSpans, cardSpans, links] = await Promise.all([
    listAccounts({ includeArchived: true }),
    prisma.bankTransaction.groupBy({ by: ['accountId'], _min: { date: true }, _max: { date: true } }),
    prisma.creditCardTransaction.groupBy({ by: ['accountId'], _min: { transactionDate: true }, _max: { transactionDate: true } }),
    prisma.syncLink.findMany({ where: { accountId: { not: null }, lastSyncedAt: { not: null } }, select: { accountId: true, lastSyncedAt: true } }),
  ])
  const span = new Map<string, { from: Date | null; to: Date | null }>()
  for (const s of bankSpans) span.set(s.accountId, { from: s._min.date, to: s._max.date })
  for (const s of cardSpans) span.set(s.accountId, { from: s._min.transactionDate, to: s._max.transactionDate })
  const sync = new Map<string, Date>()
  for (const l of links) {
    if (!l.accountId || !l.lastSyncedAt) continue
    const prev = sync.get(l.accountId)
    if (!prev || l.lastSyncedAt > prev) sync.set(l.accountId, l.lastSyncedAt)
  }
  const info = accounts
    .filter(a => a.kind === 'BANK' || a.kind === 'CREDIT_CARD')
    .map((a): AccountInfo => {
      const s = span.get(a.id)
      const last = sync.get(a.id)
      return {
        name: accountLabel({ displayName: a.displayName, cardLastFour: a.cardLastFour, kind: a.kind === 'BANK' ? 'BANK' : 'CREDIT_CARD' }),
        kind: a.kind === 'BANK' ? 'bank' : 'card',
        dataFrom: s?.from ? ymd(s.from) : null,
        dataTo: s?.to ? ymd(s.to) : null,
        lastSync: last ? ymd(last) : null,
        archived: a.archived,
      }
    })
  const notes = info.some(a => a.archived) ? ['Archived accounts are listed but left out of every total'] : []
  return { accounts: info, notes }
}

export async function listCategoriesTool(): Promise<{ categories: { name: string; kind: 'expense' | 'income' }[]; notes: string[] }> {
  const cats = await getCategories()
  return {
    categories: cats.map(c => ({ name: c.name, kind: c.kind === 'INCOME' ? 'income' : 'expense' })),
    notes: ['Rows with no category are reported under "ללא קטגוריה"; the bank\'s card payments under "תשלום כרטיס אשראי" in the bank scope'],
  }
}
