import { NextRequest, NextResponse } from 'next/server'
import { updateBankTransaction } from '@/lib/db/bank'
import { BankCategoryError, setBankCategory } from '@/lib/db/bank-categories'
import { BankTransferError, setBankTransfer } from '@/lib/db/bank-transfers'
import { logged } from '@/lib/log/route'

/**
 * `category` (a name, or null to clear) with `categoryScope` 'row' | 'rule'
 * sets the row's category (lib/db/bank-categories); the response then lists
 * every row it changed. `transfer` (true / false) with `transferScope` 'row' | 'rule' and, when true,
 * `transferAccountId` (a bank account, or null: an own account not managed here) marks the row as a
 * transfer between own accounts, or clears it (lib/db/bank-transfers). A row is hidden or a transfer,
 * never both. Other fields edit the row itself.
 */
async function handlePATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await req.json()

  if (body.category !== undefined) {
    const scope = body.categoryScope
    if (scope !== 'row' && scope !== 'rule') return NextResponse.json({ error: 'categoryScope נדרש' }, { status: 400 })
    if (body.category !== null && (typeof body.category !== 'string' || !body.category.trim())) {
      return NextResponse.json({ error: 'קטגוריה לא תקינה' }, { status: 400 })
    }
    try {
      return NextResponse.json(await setBankCategory({ id, category: body.category, scope }))
    } catch (e) {
      if (e instanceof BankCategoryError) return NextResponse.json({ error: e.message }, { status: e.status })
      throw e
    }
  }

  if (body.transfer !== undefined) {
    if (typeof body.transfer !== 'boolean') return NextResponse.json({ error: 'transfer לא תקין' }, { status: 400 })
    const scope = body.transferScope
    if (scope !== 'row' && scope !== 'rule') return NextResponse.json({ error: 'transferScope נדרש' }, { status: 400 })
    if (body.transferAccountId !== undefined && body.transferAccountId !== null && typeof body.transferAccountId !== 'string') {
      return NextResponse.json({ error: 'חשבון יעד לא תקין' }, { status: 400 })
    }
    if (body.transfer && body.ignored === true) {
      return NextResponse.json({ error: 'תנועה היא מוסתרת או העברה, לא שתיהן' }, { status: 400 })
    }
    try {
      return NextResponse.json(
        await setBankTransfer({ id, transfer: body.transfer, targetAccountId: body.transferAccountId ?? null, scope })
      )
    } catch (e) {
      if (e instanceof BankTransferError) return NextResponse.json({ error: e.message }, { status: e.status })
      throw e
    }
  }

  const updated = await updateBankTransaction(id, {
    description: body.description,
    note: body.note,
    ignored: body.ignored,
  })
  return NextResponse.json(updated)
}

export const PATCH = logged(handlePATCH)
