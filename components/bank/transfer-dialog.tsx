'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { AppDialog } from '@/components/ui/app-dialog'
import { formatDate } from '@/lib/utils/date'
import { formatCurrency } from '@/lib/utils/currency'

/** The row the window is about (a bank row as the table has it) */
export interface TransferRow {
  id: string
  date: string
  description: string
  originalDescription: string
  debit: number
  credit: number
  accountId?: string
  transfer?: boolean
  transferAccountId?: string | null
}

export interface TransferTarget {
  id: string
  name: string
}

export interface TransferChoice {
  transfer: boolean
  /** null = an own account that isn't managed here */
  targetAccountId: string | null
  scope: 'row' | 'rule'
}

/** The "not managed here" choice's value (accounts have uuids, so it can't clash) */
const UNMANAGED = 'unmanaged'

/**
 * The window of "העברה בין החשבונות שלי" (ENG-30), opened from a bank row's actions: where the money
 * went (or came from), and whether that is for this row or every row with its description.
 * A row that already is a transfer opens with its choice and offers to take the mark off.
 * Built on the app's window (components/ui/app-dialog.tsx), like the category window.
 */
export function TransferDialog<T extends TransferRow>({ row, targets, generic, onClose, onSave }: {
  row: T | undefined
  /** Every bank account of the household that isn't archived; the row's own one is left out here */
  targets: TransferTarget[]
  /** The description is generic: a rule would catch unrelated rows, so only this row */
  generic: boolean
  onClose: () => void
  onSave: (row: T, choice: TransferChoice) => Promise<void> | void
}) {
  // The last row stays while the window animates out
  const [last, setLast] = useState<T | undefined>(row)
  if (row && row !== last) setLast(row)
  const shown = row ?? last
  const out = !shown || shown.debit > 0
  return (
    <AppDialog
      open={!!row}
      onOpenChange={o => !o && onClose()}
      title={
        <span className="flex flex-col gap-0.5">
          <span className="text-xs font-normal text-muted-foreground">
            {out ? 'תנועה יוצאת' : 'תנועה נכנסת'} בבנק · {shown ? formatDate(shown.date) : ''}
          </span>
          <span>
            <bdi>{shown?.description ?? ''}</bdi>{' '}
            <span
              data-money
              data-flow={out ? 'out' : 'in'}
              className={cn('font-medium tabular-nums', out ? 'text-[hsl(var(--expense))]' : 'text-[hsl(var(--income))]')}
            >
              {shown ? formatCurrency(out ? shown.debit : shown.credit) : ''}
            </span>
          </span>
        </span>
      }
    >
      {/* Remounted per opening (keyed by the row), so it starts from the row's current mark */}
      {row && (
        <TransferBody
          key={row.id}
          row={row}
          out={out}
          targets={targets.filter(t => t.id !== row.accountId)}
          generic={generic}
          onSave={onSave}
        />
      )}
    </AppDialog>
  )
}

function TransferBody<T extends TransferRow>({ row, out, targets, generic, onSave }: {
  row: T
  out: boolean
  targets: TransferTarget[]
  generic: boolean
  onSave: (row: T, choice: TransferChoice) => Promise<void> | void
}) {
  const initial = row.transfer ? (row.transferAccountId ?? UNMANAGED) : UNMANAGED
  const [target, setTarget] = useState(initial)
  const [scope, setScope] = useState<'row' | 'rule'>('row')
  const [saving, setSaving] = useState(false)
  const direction = out ? 'היוצאות' : 'הנכנסות'
  const choices = [{ id: UNMANAGED, name: 'חשבון שלי שלא מנוהל כאן' }, ...targets]
  // A new mark is always a change; a marked row changes when its target does
  const changed = !row.transfer || target !== initial

  async function run(choice: TransferChoice) {
    setSaving(true)
    try {
      await onSave(row, choice)
    } finally {
      setSaving(false)
    }
  }

  const scopes = generic
    ? []
    : [
        { id: 'row' as const, title: 'רק התנועה הזאת', sub: 'שאר התנועות עם התיאור הזה לא משתנות' },
        {
          id: 'rule' as const,
          title: `כל התנועות ${direction} "${row.originalDescription}"`,
          sub: 'כולל תנועות שיועלו בהמשך; תנועה שסימנת ידנית לא משתנה',
        },
      ]

  return (
    <div className="mt-4 space-y-4">
      <p className="rounded-xl bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
        העברה בין החשבונות שלי אינה הוצאה או הכנסה: היא נשארת ברשימה, אבל לא נספרת בסכומים.
      </p>

      <div role="radiogroup" aria-label={out ? 'לאיזה חשבון' : 'מאיזה חשבון'} className="space-y-2">
        <p className="text-sm font-semibold">{out ? 'לאיזה חשבון' : 'מאיזה חשבון'}</p>
        <div className="flex flex-wrap gap-2">
          {choices.map(c => {
            const on = target === c.id
            return (
              <button
                key={c.id}
                role="radio"
                aria-checked={on}
                onClick={() => setTarget(c.id)}
                className={cn(
                  'inline-flex h-9 items-center justify-center rounded-full px-3.5 text-sm transition-[background-color,box-shadow,transform] duration-fast active:scale-[0.97]',
                  on ? 'bg-primary/10 font-semibold ring-2 ring-inset ring-primary' : 'bg-muted hover:bg-muted/70'
                )}
              >
                <bdi>{c.name}</bdi>
              </button>
            )
          })}
        </div>
      </div>

      {scopes.length > 0 ? (
        <div role="radiogroup" aria-label="על מה להחיל" className="space-y-2">
          <p className="text-sm font-semibold">על מה להחיל</p>
          {scopes.map(s => {
            const on = scope === s.id
            return (
              <button
                key={s.id}
                role="radio"
                aria-checked={on}
                onClick={() => setScope(s.id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-start transition-colors',
                  on ? 'bg-primary/5 ring-2 ring-inset ring-primary' : 'ring-1 ring-inset ring-border hover:bg-muted/40'
                )}
              >
                <span
                  aria-hidden
                  className={cn('h-[18px] w-[18px] shrink-0 rounded-full transition-[border-width]', on ? 'border-[6px] border-primary' : 'border-2 border-border')}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem]"><bdi>{s.title}</bdi></span>
                  <span className="block text-xs text-muted-foreground">{s.sub}</span>
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <p className="rounded-xl bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
          {`"${row.originalDescription}" הוא תיאור כללי: ההעברה נשמרת לתנועה הזאת בלבד.`}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          onClick={() => run({ transfer: true, targetAccountId: target === UNMANAGED ? null : target, scope: generic ? 'row' : scope })}
          disabled={!changed || saving}
          className="h-11 flex-1 rounded-xl bg-primary text-[0.9375rem] font-semibold text-primary-foreground transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40"
        >
          {row.transfer ? 'שמירה' : 'סימון כהעברה'}
        </button>
        {row.transfer && (
          <button
            onClick={() => run({ transfer: false, targetAccountId: null, scope: generic ? 'row' : scope })}
            disabled={saving}
            className="h-11 px-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-40"
          >
            ביטול ההעברה
          </button>
        )}
      </div>
    </div>
  )
}
