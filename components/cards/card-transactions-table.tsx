'use client'

import { startTransition, useRef, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { formatDate } from '@/lib/utils/date'
import { formatCurrency, formatCurrencyWhole } from '@/lib/utils/currency'
import { X, EyeOff, Eye } from 'lucide-react'
import { UnusualBadge } from '@/components/insights/unusual-badge'
import type { UnusualFlag } from '@/lib/insights/unusual'
import { accountPath } from '@/lib/accounts/routes'
import { MarkRecurringButton } from '@/components/recurring/mark-recurring'
import type { RowSeries } from '@/lib/insights/recurring-overrides'
import { ColumnPicker } from '@/components/ui/column-picker'
import { useExit } from '@/hooks/use-exit'
import { useRiseIn } from '@/hooks/use-rise-in'
import { columnsLine, type CardColumn } from '@/lib/tables/columns'
import { CategoryPicker, CONTAINS_SCOPE, containsScope } from '@/components/categories/category-picker'
import { suggestKeyword } from '@/lib/insights/keyword-rules'
import { BulkCategoryBar } from '@/components/categories/bulk-category-bar'
import { tableScope, type TableAccount } from '@/components/accounts/account-tag'
import { PhoneRowActions, dayKey } from '@/components/transactions/phone-rows'
import { DayGroupedRows } from '@/components/transactions/day-grouped-rows'
import { SortMenu } from '@/components/transactions/sort-menu'
import { DEFAULT_ROW_SORT, type RowSort } from '@/lib/tables/row-sort'
import { useOptimisticRows } from '@/hooks/use-optimistic-rows'
import { cardChangeHits, idsChange, type CardScope } from '@/lib/tables/category-change'
import type { SearchResult } from '@/lib/search/query'
import { MoneyText } from '@/components/ui/money-text'
import { categoryColorOf } from '@/lib/utils/category-colors'

interface CCTx {
  id: string
  accountId?: string
  transactionDate: string
  billingDate: string
  merchantName: string
  originalMerchantName: string
  category: string
  categoryOverride: string | null
  chargedAmount: number
  originalAmount: number
  originalCurrency: string
  chargedCurrency?: string
  reference?: string
  cardLastFour?: string
  transactionType?: string
  notes?: string
  ignored: boolean
}

interface Category { id: string; name: string }

export function CardTransactionsTable({
  accountId,
  accounts,
  transactions: initial,
  categories,
  activeCategory,
  showIgnored,
  hasMore: initialHasMore,
  fetchParams,
  unusual = {},
  recurring = {},
  initialColumns = [],
  categoryColors = {},
}: (
  | {
      /** The card these rows belong to */
      accountId: string
      accounts?: never
    }
  | {
      accountId?: never
      /** The /cards table: every card's charges together; with more than one, each row names its card */
      accounts: TableAccount[]
    }
) & {
  transactions: CCTx[]
  categories: Category[]
  activeCategory?: string
  showIgnored?: boolean
  hasMore?: boolean
  fetchParams?: string
  /** Unusual-transaction flags by transaction id */
  unusual?: Record<string, UnusualFlag[]>
  /** The recurring series each transaction is in, by id (ENG-71) */
  recurring?: Record<string, RowSeries>
  /** Optional columns to show (the page reads the cookie, lib/tables/columns.ts) */
  initialColumns?: string[]
  /** Each category's chart colour, for its dot in the row and the picker */
  categoryColors?: Record<string, string>
}) {
  const [columns, setColumns] = useState(initialColumns as CardColumn[])
  // The list's order (ENG-168): by date, grouped by day, unless the sort button picks amount or name
  const [sort, setSort] = useState<RowSort>(DEFAULT_ROW_SORT)
  // The row whose category window is open
  const [picking, setPicking] = useState<string | null>(null)
  // A row's category, when it is one of yours (an unmapped issuer category is none)
  const yours = new Set(categories.map(c => c.name))
  const known = (tx: CCTx) => {
    const c = tx.categoryOverride ?? tx.category
    return yours.has(c) ? c : null
  }
  const router = useRouter()
  const params = useSearchParams()
  // The charges as saved; `transactions` shows the saves still in flight on top (hooks/use-optimistic-rows.ts)
  const [saved, setTransactions] = useState(initial)
  const [transactions, show] = useOptimisticRows(saved)
  const [hasMore, setHasMore] = useState(initialHasMore ?? false)
  const [loadingMore, setLoadingMore] = useState(false)
  // Charges ticked for one category at once; the page remounts the table on a new data set, which clears it
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const activeMerchant = params.get('merchant')
  const pagePath = accountPath('CREDIT_CARD', accountId)
  const scope = tableScope(accountId, accounts)
  // A charge is changed through its own card, whichever page lists it
  const cardOf = (tx: CCTx) => tx.accountId ?? accountId ?? ''
  const api = (cardId: string) => `/api/cards/${encodeURIComponent(cardId)}/transactions`
  // The merchant rule covers the cards of the charge's company (its provider), not every card listed
  const companyOf = (tx: CCTx) => scope.byId.get(cardOf(tx))?.provider ?? cardOf(tx)

  // "טען עוד": the rows that arrive rise in, the ones on screen stay
  const tableRef = useRef<HTMLDivElement>(null)
  const riseIn = useRiseIn(tableRef)

  async function loadMore() {
    if (!fetchParams) return
    setLoadingMore(true)
    const res = await fetch(
      accountId
        ? `${api(accountId)}?${fetchParams}&skip=${transactions.length}`
        : `/api/cards/transactions?${fetchParams}&${scope.query}&skip=${transactions.length}`
    )
    const more: CCTx[] = await res.json()
    setTransactions(prev => [...prev, ...more])
    riseIn(more.map(t => t.id))
    setHasMore(more.length === 50)
    setLoadingMore(false)
  }

  /** The error a failed write carries, or the plain one */
  const failure = async (res: Response | null) => (res && (await res.json().catch(() => null))?.error) || 'שמירת הקטגוריה נכשלה'

  /**
   * 'row' sets this charge only; 'merchant' every charge of the merchant, and later files too;
   * 'contains' every transaction whose text contains `pattern` (a contains-text rule).
   * The rows this reaches (lib/tables/category-change.ts) show the category at once; the
   * save runs behind. When it lands the server's answer counts (a rule's real reach); when
   * it fails the rows go back and the error shows.
   */
  function saveCategory(tx: CCTx, categoryOverride: string, scope: CardScope, pattern?: string) {
    const patch = (t: CCTx): CCTx => ({ ...t, categoryOverride })
    const guess = { hits: cardChangeHits(tx, scope, companyOf), patch }
    startTransition(async () => {
      show(guess)
      let res: Response | null = null
      try {
        res =
          scope === 'contains'
            ? await fetch('/api/category-keyword-rules', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pattern, category: categoryOverride, fromRow: { source: 'card', id: tx.id } }),
              })
            : await fetch(`${api(cardOf(tx))}/${tx.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ categoryOverride, categoryScope: scope }),
              })
      } catch {}
      if (!res?.ok) {
        const error = await failure(res)
        startTransition(() => setCategoryError(error))
        return
      }
      // A text rule reaches other cards and the bank too; these are the loaded rows it changed
      const change = scope === 'contains' ? idsChange((await res.json() as { cardIds: string[] }).cardIds, patch) : guess
      startTransition(() => {
        setCategoryError(null)
        setTransactions(prev => prev.map(t => (change.hits(t) ? change.patch(t) : t)))
      })
      // The page's totals and donuts count categories too
      router.refresh()
    })
  }

  const selectableRows = transactions.filter(t => !t.ignored)
  const allSelected = selectableRows.length > 0 && selectableRows.every(t => selected.has(t.id))

  function toggleSelected(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectableRows.map(t => t.id)))
  }

  /**
   * Every ticked charge gets the category as its own choice (no merchant rule), shown at
   * once; the selection clears. Each card's charges go through that card, so on /cards one
   * save per card ticked. A card that fails puts its charges back and ticks them again,
   * with the error; cards saved before it keep the category.
   */
  async function saveBulkCategory(category: string | null) {
    if (category === null) return
    const byCard = new Map<string, string[]>()
    for (const t of transactions) {
      if (selected.has(t.id)) byCard.set(cardOf(t), [...(byCard.get(cardOf(t)) ?? []), t.id])
    }
    const patch = (t: CCTx): CCTx => ({ ...t, categoryOverride: category })
    setSelected(new Set())
    startTransition(async () => {
      show(idsChange([...byCard.values()].flat(), patch))
      const changed = new Set<string>()
      const unsaved = new Set<string>()
      let error: string | null = null
      for (const [cardId, ids] of byCard) {
        if (error) {
          for (const id of ids) unsaved.add(id)
          continue
        }
        let res: Response | null = null
        try {
          res = await fetch(`${api(cardId)}/bulk-category`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids, category }),
          })
        } catch {}
        if (!res?.ok) {
          error = await failure(res)
          for (const id of ids) unsaved.add(id)
          continue
        }
        for (const id of (await res.json() as { updatedIds: string[] }).updatedIds) changed.add(id)
      }
      startTransition(() => {
        setCategoryError(error)
        if (changed.size) setTransactions(prev => prev.map(t => (changed.has(t.id) ? patch(t) : t)))
        if (unsaved.size) setSelected(unsaved)
      })
      if (changed.size) router.refresh()
    })
  }

  async function toggleIgnored(tx: CCTx) {
    // A hidden charge takes no category, so it leaves the selection
    if (!tx.ignored) setSelected(prev => (prev.has(tx.id) ? new Set([...prev].filter(id => id !== tx.id)) : prev))
    const ignored = !tx.ignored
    await fetch(`${api(cardOf(tx))}/${tx.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ignored }),
    })
    if (showIgnored) {
      setTransactions(prev => prev.map(t => t.id === tx.id ? { ...t, ignored } : t))
    } else {
      setTransactions(prev => prev.filter(t => t.id !== tx.id))
    }
  }

  function filterMerchant(name: string) {
    const sp = new URLSearchParams(params.toString())
    sp.set('merchant', name)
    router.push(`${pagePath}?${sp.toString()}`, { scroll: false })
  }

  function clearMerchant() {
    const sp = new URLSearchParams(params.toString())
    sp.delete('merchant')
    router.push(`${pagePath}?${sp.toString()}`, { scroll: false })
  }

  function clearCategory() {
    const sp = new URLSearchParams(params.toString())
    sp.delete('category')
    router.push(`${pagePath}?${sp.toString()}`, { scroll: false })
  }

  function toggleShowIgnored() {
    const sp = new URLSearchParams(params.toString())
    if (showIgnored) {
      sp.delete('showIgnored')
    } else {
      sp.set('showIgnored', 'true')
    }
    router.push(`${pagePath}?${sp.toString()}`, { scroll: false })
  }

  const hasFilter = activeMerchant || activeCategory

  // The phone rows (components/transactions/phone-rows.tsx): the same charges as search results.
  // The date is the purchase date, as the table's main date reads it
  const phoneRows: SearchResult[] = transactions.map(tx => ({
    id: tx.id,
    source: 'card',
    accountId: cardOf(tx),
    accountName: scope.byId.get(cardOf(tx))?.name ?? '',
    date: dayKey(tx.transactionDate),
    dateMs: 0,
    description: tx.merchantName,
    amount: tx.chargedAmount,
    category: known(tx) ?? undefined,
    // On the second line, unless "הערות" is among the picked columns (then it is on the columns line)
    note: columns.includes('notes') ? undefined : tx.notes || undefined,
    ignored: tx.ignored,
    recurringLabel: recurring[tx.id]?.manual ? recurring[tx.id].name : undefined,
  }))
  const txById = new Map(transactions.map(t => [t.id, t]))
  // The bulk bar eases out when the last tick goes, with the figures it showed
  const bulk = useExit(
    selected.size > 0
      ? { count: selected.size, total: transactions.filter(t => selected.has(t.id)).reduce((sum, t) => sum + t.chargedAmount, 0) }
      : null
  )

  return (
    <div className="space-y-3">
      {/* Toolbar: the active filters at the start, "עמודות" and "הצג מוסתרים" always at the end */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        {hasFilter ? (
          <div className="flex items-center gap-2 text-sm flex-wrap">
            <span className="text-muted-foreground text-xs">מסנן:</span>
            {activeMerchant && (
              <span className="inline-flex items-center gap-1 bg-primary/10 text-primary text-xs px-2.5 py-1 rounded-full font-medium">
                {activeMerchant}
                <button onClick={clearMerchant} aria-label="הסר מסנן בית עסק">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {activeCategory && (
              <span className="inline-flex items-center gap-1 bg-primary/10 text-primary text-xs px-2.5 py-1 rounded-full font-medium">
                {activeCategory}
                <button onClick={clearCategory} aria-label="הסר מסנן קטגוריה">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        ) : <div />}
        <div className="ms-auto flex items-center gap-3">
          {/* Desktop: columns of the table; phones: a line under every row */}
          <SortMenu value={sort} onChange={setSort} />
          <ColumnPicker kind="card" shown={columns} onChange={next => setColumns(next as CardColumn[])} />
          {/* 44px tall (the padding, taken back by the margin so the toolbar keeps its height), not wider than its text */}
          <label className="-my-3 flex min-h-11 items-center gap-2 py-3 text-sm text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!!showIgnored}
              onChange={toggleShowIgnored}
              className="accent-primary w-3.5 h-3.5"
            />
            הצג מוסתרים
          </label>
        </div>
      </div>

      {categoryError && <p role="alert" className="text-sm text-destructive">{categoryError}</p>}

      {bulk.item && (
        <BulkCategoryBar
          count={bulk.item.count}
          kind="expense"
          context="חיובים בכרטיס"
          amount={formatCurrencyWhole(bulk.item.total)}
          categories={categories.map(c => ({ name: c.name, color: categoryColors[c.name] }))}
          onApply={saveBulkCategory}
          onClear={() => setSelected(new Set())}
          leaving={bulk.leaving}
        />
      )}

      {/* Table; data-swap: it eases in when the page swaps the rows (components/ui/data-swap.tsx) */}
      <div ref={tableRef} data-swap className="rounded-xl surface overflow-hidden">
        <DayGroupedRows
          rows={phoneRows}
          sort={sort}
          selected={selected}
          canSelect={r => !txById.get(r.id)!.ignored}
          onToggle={toggleSelected}
          onOpen={r => setPicking(r.id)}
          showAccount={scope.several}
          categoryColor={r => (r.category ? (categoryColors[r.category] ?? categoryColorOf(r.category)) : undefined)}
          selectAll={{ checked: allSelected, indeterminate: selected.size > 0 && !allSelected, disabled: selectableRows.length === 0, onToggle: toggleAll }}
          amountNote={r => {
            const tx = txById.get(r.id)!
            return !tx.ignored && tx.originalCurrency !== '₪' && !columns.includes('originalAmount')
              ? `${tx.originalAmount} ${tx.originalCurrency}`
              : undefined
          }}
          // The billing date beside the purchase date the rows are grouped by, on wide screens
          sideNote={r => `חיוב ${formatDate(txById.get(r.id)!.billingDate)}`}
          meta={r => {
            const tx = txById.get(r.id)!
            return !tx.ignored && unusual[tx.id]?.length
              ? unusual[tx.id].map(f => <UnusualBadge key={f.reason} flag={f} className="align-middle" />)
              : null
          }}
          // "עמודות": the picked ones as a line under every row
          extra={
            columns.length
              ? r => {
                  const tx = txById.get(r.id)!
                  return columnsLine('card', columns, {
                    chargedCurrency: tx.chargedCurrency || '₪',
                    originalAmount: `${tx.originalAmount} ${tx.originalCurrency}`,
                    reference: tx.reference,
                    cardLastFour: tx.cardLastFour,
                    transactionType: tx.transactionType,
                    notes: tx.notes,
                  })
                }
              : undefined
          }
          actions={r => {
            const tx = txById.get(r.id)!
            return (
              <>
                {/* Mark as recurring (ENG-71): expenses only; other rows keep its place */}
                {!tx.ignored && tx.chargedAmount > 0 ? (
                  <MarkRecurringButton source="card" transactionId={tx.id} seriesName={recurring[tx.id]?.name} className="align-middle" />
                ) : (
                  <span aria-hidden className="inline-block h-7 w-7" />
                )}
                <button
                  onClick={() => toggleIgnored(tx)}
                  aria-label={tx.ignored ? 'בטל התעלמות' : 'התעלם מעסקה'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-muted"
                >
                  {tx.ignored ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
                </button>
              </>
            )
          }}
        />
        {transactions.length === 0 && (
          <p className="text-center py-10 text-muted-foreground text-sm">אין עסקאות לתקופה זו</p>
        )}
      </div>

      {hasMore && (
        <div className="flex justify-center pt-1">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="px-5 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors font-medium"
          >
            {loadingMore ? 'טוען...' : 'טען עוד'}
          </button>
        </div>
      )}

      {/* One window for every row's category pill; the bank table opens the same one */}
      <CardCategoryWindow
        tx={picking ? transactions.find(t => t.id === picking) : undefined}
        categories={categories}
        colors={categoryColors}
        onClose={() => setPicking(null)}
        onSave={(tx, category, scope, pattern) => {
          setPicking(null)
          saveCategory(tx, category, scope, pattern)
        }}
        onFilterMerchant={tx => {
          setPicking(null)
          filterMerchant(tx.merchantName)
        }}
        footer={tx => (
          <PhoneRowActions
            source="card"
            id={tx.id}
            seriesName={recurring[tx.id]?.name}
            canMark={!tx.ignored && tx.chargedAmount > 0}
            ignored={tx.ignored}
            onToggleIgnored={async () => { setPicking(null); await toggleIgnored(tx) }}
          />
        )}
      />
    </div>
  )
}

/** The category window of one card charge (components/categories/category-picker.tsx) */
function CardCategoryWindow({ tx, categories, colors, onClose, onSave, onFilterMerchant, footer }: {
  tx: CCTx | undefined
  categories: Category[]
  colors: Record<string, string>
  onClose: () => void
  onSave: (tx: CCTx, category: string, scope: CardScope, pattern?: string) => void
  /** "כל העסקאות מהעסק הזה": filter the table to the charge's merchant */
  onFilterMerchant: (tx: CCTx) => void
  /** Phone-only row actions (components/transactions/phone-rows.tsx) */
  footer?: (tx: CCTx) => ReactNode
}) {
  // The last charge stays while the window animates out
  const [last, setLast] = useState<CCTx | undefined>(tx)
  if (tx && tx !== last) setLast(tx)
  const shown = tx ?? last
  return (
    <CategoryPicker
      open={!!tx}
      onOpenChange={o => !o && onClose()}
      context={`חיוב בכרטיס · ${shown ? formatDate(shown.transactionDate) : ''}`}
      title={shown?.merchantName ?? ''}
      detail={shown?.notes || undefined}
      amount={shown ? formatCurrency(shown.chargedAmount) : ''}
      amountTone="expense"
      categories={categories.map(c => ({ name: c.name, color: colors[c.name] ?? categoryColorOf(c.name) }))}
      createKind="EXPENSE"
      bodyDisabled={!!shown?.ignored}
      merchantYear={shown ? { source: 'card', id: shown.id, year: new Date(shown.billingDate).getFullYear() } : undefined}
      merchantAll={shown && !shown.ignored ? { onClick: () => onFilterMerchant(shown) } : undefined}
      footer={shown && footer?.(shown)}
      current={shown && categories.some(c => c.name === (shown.categoryOverride ?? shown.category)) ? shown.categoryOverride ?? shown.category : null}
      scopes={
        shown
          ? [
              { id: 'row', title: 'רק החיוב הזה', sub: `שאר החיובים מ${shown.merchantName} לא משתנים` },
              { id: 'merchant', title: `כל החיובים מ${shown.merchantName}`, sub: 'בכל הכרטיסים של החברה, וגם בקבצים הבאים' },
              containsScope(shown.originalMerchantName, 'EXPENSE', suggestKeyword(shown.originalMerchantName)),
            ]
          : undefined
      }
      onSave={(category, scope, pattern) =>
        shown && category
          ? onSave(shown, category, scope === 'merchant' ? 'merchant' : scope === CONTAINS_SCOPE ? 'contains' : 'row', pattern)
          : undefined
      }
    />
  )
}
