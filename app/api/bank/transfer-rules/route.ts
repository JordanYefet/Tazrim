import { NextRequest, NextResponse } from 'next/server'
import { normalizeProvider } from '@/lib/db/aliases'
import { BankTransferError, removeBankTransferRule, setBankTransferRule } from '@/lib/db/bank-transfers'
import type { BankDirection } from '@/lib/insights/bank-categories'
import { logged } from '@/lib/log/route'

// A bank description's transfer rule (ENG-30), added or removed outside the transaction's dialog

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

function parse(body: Record<string, unknown>) {
  const provider = text(body.provider) && normalizeProvider(text(body.provider))
  const originalDescription = text(body.originalDescription)
  const direction = body.direction === 'IN' || body.direction === 'OUT' ? (body.direction as BankDirection) : null
  return provider && originalDescription && direction ? { provider, originalDescription, direction } : null
}

/** { provider, originalDescription, direction, transferAccountId? }: the rule, applied to the rows not marked by hand */
async function handlePOST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rule = parse(body)
  if (!rule) return NextResponse.json({ error: 'חסרים ספק, תיאור או כיוון' }, { status: 400 })
  const target = body.transferAccountId
  if (target !== undefined && target !== null && typeof target !== 'string') {
    return NextResponse.json({ error: 'חשבון יעד לא תקין' }, { status: 400 })
  }
  try {
    return NextResponse.json(await setBankTransferRule({ ...rule, targetAccountId: target ?? null }))
  } catch (e) {
    if (e instanceof BankTransferError) return NextResponse.json({ error: e.message }, { status: e.status })
    throw e
  }
}

/** { provider, originalDescription, direction }: the rule goes, and the rows it marked are unmarked */
async function handleDELETE(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rule = parse(body)
  if (!rule) return NextResponse.json({ error: 'חסרים ספק, תיאור או כיוון' }, { status: 400 })
  await removeBankTransferRule(rule)
  return NextResponse.json({ ok: true })
}

export const POST = logged(handlePOST)
export const DELETE = logged(handleDELETE)
