'use client'

import { Fragment, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { ArrowLeftRight, CreditCard, EyeOff, Repeat } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { formatCurrency } from '@/lib/utils/currency'
import { categoryColorOf } from '@/lib/utils/category-colors'
import { categoryIcon } from '@/lib/utils/category-icons'
import { CARD_PAYMENT_CATEGORY } from '@/lib/insights/bank-categories'
import { prefersReducedMotion } from '@/lib/spring'
import { dayHeader, groupByDay, groupsByDay, sortRows, type RowSort } from '@/lib/tables/row-sort'
import type { SearchResult } from '@/lib/search/query'
import { MoneyText } from '@/components/ui/money-text'

/**
 * The transaction lists on every width (ENG-169, as the iPhone app's lists): no table, one row per transaction,
 * grouped under day headers ("היום · 22 בדצמבר") while the list is in date order. Each row:
 *
 *   [icon]  description [badges] ……………… amount
 *           category · account · note …… foreign amount / balance
 *           the columns picked in "עמודות" (only when some are; then on every row)
 *
 * The icon is the category's (lib/utils/category-icons.ts) in a square tinted with its fixed colour. A tap opens
 * the row's window, which holds the row's actions; on wide screens the actions (`actions`) also sit at the row's
 * end. Sorted by amount or name (the sort button, ENG-168) the day headers go and the rows glide to their new
 * places (FLIP, no motion under reduced motion). Rows are keyed by id, so a filter or a new page of rows updates
 * the list in place instead of rebuilding it.
 */
export function DayGroupedRows({
  rows,
  sort,
  selected,
  canSelect,
  onToggle,
  onOpen,
  showAccount,
  categoryColor,
  meta,
  amountNote,
  sideNote,
  extra,
  actions,
  selectAll,
}: {
  rows: SearchResult[]
  sort: RowSort
  selected: ReadonlySet<string>
  canSelect: (row: SearchResult) => boolean
  onToggle: (id: string) => void
  /** Open the row's window (every row, hidden ones too, so they can be unhidden) */
  onOpen: (row: SearchResult) => void
  /** Name the account in each row (a combined list) */
  showAccount: boolean
  /** The category's colour; defaults to its fixed colour */
  categoryColor?: (row: SearchResult) => string | undefined
  /** Badges on the first line, after the description (a card payment's cards, unusual flags) */
  meta?: (row: SearchResult) => ReactNode
  /** A small note at the end of the second line (a foreign amount) */
  amountNote?: (row: SearchResult) => string | undefined
  /** Wide screens only: a small figure under the amount (the balance) */
  sideNote?: (row: SearchResult) => string | undefined
  /** The "עמודות" picked, as one line per row; undefined = no such line */
  extra?: (row: SearchResult) => string
  /** Wide screens only: buttons at the row's end (they sit above the row's tap area) */
  actions?: (row: SearchResult) => ReactNode
  /** Wide screens: a header with a tick box for every loaded row */
  selectAll?: { checked: boolean; indeterminate: boolean; disabled: boolean; onToggle: () => void }
}) {
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort])
  const grouped = groupsByDay(sort)
  const groups = useMemo(() => (grouped ? groupByDay(sorted) : [{ day: '', rows: sorted }]), [grouped, sorted])

  // FLIP: when the order changes, every row starts where it was and glides to its new place
  const listRef = useRef<HTMLDivElement>(null)
  const lastTops = useRef(new Map<string, number>())
  const lastSort = useRef(sort)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const rowsNow = Array.from(list.querySelectorAll<HTMLElement>('[data-flip-id]'))
    const tops = new Map(rowsNow.map(el => [el.dataset.flipId!, el.getBoundingClientRect().top + window.scrollY]))
    if (lastSort.current !== sort && !prefersReducedMotion()) {
      for (const el of rowsNow) {
        const before = lastTops.current.get(el.dataset.flipId!)
        const after = tops.get(el.dataset.flipId!)
        if (before === undefined || after === undefined || before === after) continue
        el.animate([{ transform: `translateY(${before - after}px)` }, { transform: 'translateY(0)' }], {
          duration: 420,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        })
      }
    }
    lastSort.current = sort
    lastTops.current = tops
  })

  return (
    <div ref={listRef}>
      {selectAll && rows.length > 0 && (
        <div className="hidden items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground md:flex">
          <label className="-m-2 inline-flex cursor-pointer items-center gap-2 p-2">
            <input
              type="checkbox"
              aria-label="בחירת כל התנועות שנטענו"
              checked={selectAll.checked}
              ref={el => { if (el) el.indeterminate = selectAll.indeterminate }}
              disabled={selectAll.disabled}
              onChange={selectAll.onToggle}
              className="h-4 w-4 cursor-pointer accent-primary disabled:cursor-default"
            />
            בחירת הכל
          </label>
        </div>
      )}
      {groups.map(g => (
        <Fragment key={g.day || 'all'}>
          {grouped && (
            <h3 className="day-header border-b border-border/60 bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground">
              {dayHeader(g.day)}
            </h3>
          )}
          <ul className="flex flex-col divide-y divide-border/60 border-b border-border/60 last:border-b-0">
            {g.rows.map(r => (
              <Row
                key={`${r.source}:${r.id}`}
                r={r}
                selected={selected.has(r.id)}
                canSelect={canSelect(r)}
                onToggle={onToggle}
                onOpen={onOpen}
                showAccount={showAccount}
                color={r.category && !r.transfer ? (categoryColor?.(r) ?? categoryColorOf(r.category)) : undefined}
                badges={meta?.(r)}
                note={amountNote?.(r)}
                side={sideNote?.(r)}
                extraText={extra?.(r)}
                actions={actions?.(r)}
              />
            ))}
          </ul>
        </Fragment>
      ))}
    </div>
  )
}

function Row({ r, selected, canSelect, onToggle, onOpen, showAccount, color, badges, note, side, extraText, actions }: {
  r: SearchResult
  selected: boolean
  canSelect: boolean
  onToggle: (id: string) => void
  onOpen: (row: SearchResult) => void
  showAccount: boolean
  color?: string
  badges?: ReactNode
  note?: string
  side?: string
  extraText?: string
  actions?: ReactNode
}) {
  const income = r.amount < 0
  const cardPayment = r.category === CARD_PAYMENT_CATEGORY
  const Icon = r.transfer ? ArrowLeftRight : cardPayment ? CreditCard : categoryIcon(r.category)
  const label = r.transfer ? r.transferLabel : (r.category ?? 'ללא קטגוריה')
  const metaParts = [label, showAccount ? r.accountName : undefined].filter(Boolean)
  return (
    <li data-flip-id={`${r.source}:${r.id}`} data-row-id={r.id} className={cn('relative flex items-center gap-1 bg-transparent', selected && 'bg-primary/5')}>
      <div className="relative z-10 shrink-0">
        <label className="flex h-11 w-11 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            aria-label={`בחירת ${r.description}`}
            checked={selected}
            disabled={!canSelect}
            onChange={() => onToggle(r.id)}
            className="h-4 w-4 cursor-pointer accent-primary disabled:cursor-default disabled:opacity-30"
          />
        </label>
      </div>
      {/* The row opens in place: a button stretched over it, so links in the badges and the actions stay clickable */}
      <button
        type="button"
        onClick={() => onOpen(r)}
        aria-label={r.description}
        className="absolute inset-0 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <span
        aria-hidden
        className={cn('pointer-events-none relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', !color && 'bg-muted text-muted-foreground', r.ignored && 'opacity-60')}
        style={color ? { backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color } : undefined}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className={cn('pointer-events-none relative min-w-0 flex-1 py-2.5 ps-2 pe-4', r.ignored && 'opacity-60')}>
        <div className="flex h-[22px] min-w-0 items-center gap-2">
          <span className={cn('min-w-0 truncate text-sm font-medium', r.ignored && 'line-through')}>{r.description}</span>
          {badges && <span className="pointer-events-auto relative flex shrink-0 items-center gap-1">{badges}</span>}
          <span className="min-w-2 flex-1" aria-hidden />
          <span
            data-money
            data-flow={r.transfer ? undefined : income ? 'in' : 'out'}
            className={cn('shrink-0 text-sm font-semibold tabular-nums', r.transfer ? 'text-muted-foreground' : income ? 'text-[hsl(var(--income))]' : 'text-foreground')}
          >
            {`${income ? '+' : ''}${formatCurrency(Math.abs(r.amount))}`}
          </span>
        </div>
        <div className="mt-0.5 flex h-[20px] min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {metaParts.join(' · ')}
            {r.note && <> · <bdi>{r.note}</bdi></>}
          </span>
          {r.recurringLabel && <Repeat className="h-3.5 w-3.5 shrink-0 text-primary" aria-label={`חיוב קבוע: ${r.recurringLabel}`} />}
          {r.ignored && <EyeOff className="h-3.5 w-3.5 shrink-0" aria-label="מוסתרת" />}
          {note && (
            <span className="shrink-0 text-[0.6875rem] tabular-nums" dir="ltr">
              <MoneyText>{note}</MoneyText>
            </span>
          )}
          {side && (
            <span className="hidden shrink-0 text-[0.6875rem] tabular-nums md:inline">
              <MoneyText>{side}</MoneyText>
            </span>
          )}
        </div>
        {extraText !== undefined && (
          <p className="mt-0.5 h-4 truncate text-[0.6875rem] leading-4 text-muted-foreground"><MoneyText>{extraText || '—'}</MoneyText></p>
        )}
      </div>
      {actions && <div className="relative z-10 hidden shrink-0 items-center gap-0.5 pe-3 md:flex">{actions}</div>}
    </li>
  )
}
