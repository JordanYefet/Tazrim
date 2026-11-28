import { prisma, type Db } from './client'
import { directionOf, isCardPaymentRow, type BankDirection } from '../insights/bank-categories'
import { isGenericDescription, listGenericDescriptions } from './generic-descriptions'

/**
 * Transfers between the owner's own accounts (ENG-30). A marked row counts like a hidden one
 * in every number (lib/insights/transfer.ts) but stays in the lists. The target account is a
 * managed bank account, or null: an own account Tazrim doesn't manage.
 *
 * A BankTransferRule is "every row of this description and direction at this provider's banks is a
 * transfer", applied like a category rule: on import and sync, and when saved, to rows not marked
 * by hand (`transferManual`).
 */

export class BankTransferError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

const ruleKey = (direction: BankDirection, originalDescription: string) => `${direction}|${originalDescription}`

/** direction|originalDescription -> target account id (null: not managed here), for one provider's rules. A generic description never has one. */
export async function getBankTransferRules(provider: string, db: Db = prisma): Promise<Map<string, string | null>> {
  const generic = await listGenericDescriptions(db)
  const rules = await db.bankTransferRule.findMany({ where: { provider, originalDescription: { notIn: generic } } })
  return new Map(rules.map(r => [ruleKey(r.direction as BankDirection, r.originalDescription), r.transferAccountId]))
}

/** The rule's marks for an incoming row, or null when it is no transfer (card payments never are). */
export function transferRuleFor(
  rules: Map<string, string | null>,
  row: { originalDescription: string; description: string; debit: number; credit: number }
): { transferAccountId: string | null } | null {
  if (isCardPaymentRow(row)) return null
  const key = ruleKey(directionOf(row), row.originalDescription)
  return rules.has(key) ? { transferAccountId: rules.get(key) ?? null } : null
}

const directionWhere = (direction: BankDirection) => (direction === 'OUT' ? { debit: { gt: 0 } } : { credit: { gt: 0 } })

/** A target must be another bank account of the household; null = an own account not managed here */
async function checkTarget(targetAccountId: string | null, ownAccountId: string | null, db: Db = prisma) {
  if (targetAccountId === null) return
  const target = await db.account.findUnique({ where: { id: targetAccountId } })
  if (!target || target.kind !== 'BANK') throw new BankTransferError('חשבון היעד לא נמצא', 400)
  if (targetAccountId === ownAccountId) throw new BankTransferError('אי אפשר להעביר לאותו חשבון', 400)
}

export interface SetBankTransferResult {
  /** Rows whose mark changed, this one included */
  updatedIds: string[]
}

/** What marking does to a row: a transfer is neither hidden nor categorised */
const marked = (transferAccountId: string | null, manual: boolean) => ({
  transfer: true,
  transferAccountId,
  transferManual: manual,
  ignored: false,
  category: null,
  categoryManual: false,
})

/**
 * Marks a bank row as a transfer (`transfer: true`, to `targetAccountId` or null) or clears the mark.
 * `scope: 'row'` is a choice by hand, which rules never overwrite. `scope: 'rule'` saves (or, clearing,
 * removes) "every row with this description, same direction, at this provider's banks" and applies it
 * to this row and to the others not marked by hand. Marking clears the row's hidden flag and category.
 */
export async function setBankTransfer(params: {
  id: string
  transfer: boolean
  targetAccountId?: string | null
  scope: 'row' | 'rule'
}): Promise<SetBankTransferResult> {
  const tx = await prisma.bankTransaction.findUnique({ where: { id: params.id }, include: { account: true } })
  if (!tx) throw new BankTransferError('לא נמצא', 404)
  const target = params.transfer ? params.targetAccountId ?? null : null
  if (params.transfer) {
    if (isCardPaymentRow(tx)) throw new BankTransferError('התשלום לחברת האשראי כבר מטופל בנפרד: אין צורך לסמן אותו', 400)
    await checkTarget(target, tx.accountId)
  }

  if (params.scope === 'row') {
    await prisma.bankTransaction.update({
      where: { id: tx.id },
      data: params.transfer ? marked(target, true) : { transfer: false, transferAccountId: null, transferManual: true },
    })
    return { updatedIds: [tx.id] }
  }

  if (params.transfer && (await isGenericDescription(tx.originalDescription))) {
    throw new BankTransferError('תיאור כללי: ההעברה מסומנת לתנועה זו בלבד', 400)
  }
  // This row follows the rule from now on, like the others it covers
  await prisma.bankTransaction.update({ where: { id: tx.id }, data: { transferManual: false } })
  return applyTransferRule({
    provider: tx.account.provider,
    originalDescription: tx.originalDescription,
    direction: directionOf(tx),
    transfer: params.transfer,
    targetAccountId: target,
    alsoId: tx.id,
  })
}

/** A rule added from a form: "every <description> going <direction> is a transfer" */
export async function setBankTransferRule(params: {
  provider: string
  originalDescription: string
  direction: BankDirection
  targetAccountId?: string | null
}): Promise<SetBankTransferResult> {
  if (await isGenericDescription(params.originalDescription)) {
    throw new BankTransferError('תיאור כללי: ההעברה מסומנת לתנועה זו בלבד', 400)
  }
  await checkTarget(params.targetAccountId ?? null, null)
  return applyTransferRule({ ...params, transfer: true, targetAccountId: params.targetAccountId ?? null })
}

/** Removes one rule and un-marks the rows it marked (not the ones marked by hand) */
export async function removeBankTransferRule(rule: { provider: string; originalDescription: string; direction: BankDirection }) {
  return applyTransferRule({ ...rule, transfer: false, targetAccountId: null })
}

async function applyTransferRule(rule: {
  provider: string
  originalDescription: string
  direction: BankDirection
  transfer: boolean
  targetAccountId: string | null
  /** The row the rule was saved from: marked even when it is hidden */
  alsoId?: string
}): Promise<SetBankTransferResult> {
  const key = { provider: rule.provider, originalDescription: rule.originalDescription, direction: rule.direction }
  return prisma.$transaction(async db => {
    if (!rule.transfer) {
      await db.bankTransferRule.deleteMany({ where: key })
    } else {
      await db.bankTransferRule.upsert({
        where: { provider_originalDescription_direction: key },
        update: { transferAccountId: rule.targetAccountId },
        create: { ...key, transferAccountId: rule.targetAccountId },
      })
    }
    return { updatedIds: await setRuleRows(db, rule) }
  })
}

/**
 * Gives a provider's rows of one description and direction the rule's mark, or with none (the rule went)
 * takes the mark off the ones it set. Rows marked by hand, hidden rows (except the one the rule came
 * from) and card payments are left alone. Returns the rows it changed.
 */
async function setRuleRows(
  db: Db,
  rule: { provider: string; originalDescription: string; direction: BankDirection; transfer: boolean; targetAccountId: string | null; alsoId?: string }
): Promise<string[]> {
  const candidates = await db.bankTransaction.findMany({
    where: {
      originalDescription: rule.originalDescription,
      account: { provider: rule.provider, kind: 'BANK' as const },
      ...directionWhere(rule.direction),
      ...(rule.transfer ? {} : { transfer: true }),
      OR: [{ transferManual: false }, ...(rule.alsoId ? [{ id: rule.alsoId }] : [])],
    },
    select: { id: true, accountId: true, ignored: true, description: true, originalDescription: true, debit: true, credit: true },
  })
  const rows = candidates.filter(r => !isCardPaymentRow(r) && (!rule.transfer || !r.ignored || r.id === rule.alsoId))
  const ids = rows.filter(r => r.accountId !== rule.targetAccountId).map(r => r.id)
  // A row can't be a transfer to its own account: those stay unmarked
  if (rule.transfer) {
    if (ids.length) await db.bankTransaction.updateMany({ where: { id: { in: ids } }, data: marked(rule.targetAccountId, false) })
    return ids
  }
  const all = rows.map(r => r.id)
  if (all.length) await db.bankTransaction.updateMany({ where: { id: { in: all } }, data: { transfer: false, transferAccountId: null } })
  return all
}

/** Every transfer rule, with its target's name, for settings screens */
export async function listBankTransferRules() {
  return prisma.bankTransferRule.findMany({
    orderBy: [{ originalDescription: 'asc' }],
    include: { transferAccount: { select: { displayName: true } } },
  })
}
