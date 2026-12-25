'use client'

import { startTransition } from 'react'
import { useRouter } from 'next/navigation'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ListFilter } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { withQuery } from '@/lib/accounts/routes'
import type { BankDirection } from '@/lib/insights/bank-categories'
import { cookieAssignment } from '@/lib/nav/state'
import { columnsCookie, columnsFor, formatColumns, type TableKind } from '@/lib/tables/columns'
import { DEFAULT_ROW_SORT, ROW_SORTS, type RowSort } from '@/lib/tables/row-sort'

/** A bank page's all / income / expenses (`?flow=in|out`): the page's path and params, and the side shown */
export interface FlowChoice {
  basePath: string
  params: Record<string, string | undefined>
  current?: BankDirection
}

const FLOWS: { value?: 'in' | 'out'; direction?: BankDirection; label: string }[] = [
  { label: 'הכל' },
  { value: 'in', direction: 'IN', label: 'הכנסות' },
  { value: 'out', direction: 'OUT', label: 'הוצאות' },
]

const ITEM =
  'group flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition-colors data-[highlighted]:bg-muted'
const LABEL = 'px-2.5 pb-1 pt-2 text-xs text-muted-foreground'

function Tick() {
  return (
    <span className="flex h-4 w-4 items-center justify-center">
      <DropdownMenu.ItemIndicator>
        <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
      </DropdownMenu.ItemIndicator>
    </span>
  )
}

/**
 * The list's one filter button, as the iPhone app's (TableFilterMenu): income / expenses / all on a bank page,
 * "הצג מוסתרים", the order ("מיון", ENG-168) and the optional columns ("עמודות", lib/tables/columns.ts). The icon is
 * filled while a filter or an order other than the default is on. Replaces the flow pills, the sort button, the
 * columns button and the hidden-rows box above the list.
 */
export function ListFilterMenu({
  flow,
  showIgnored,
  onToggleShowIgnored,
  sort,
  onSort,
  columns,
}: {
  flow?: FlowChoice
  showIgnored: boolean
  onToggleShowIgnored: () => void
  sort: RowSort
  onSort: (next: RowSort) => void
  columns: { kind: TableKind; shown: string[]; onChange: (next: string[]) => void }
}) {
  const router = useRouter()
  const active = !!flow?.current || showIgnored || sort !== DEFAULT_ROW_SORT
  const all = columnsFor(columns.kind)

  function pickFlow(value?: 'in' | 'out') {
    if (!flow) return
    // A category belongs to one side, so it is dropped with the flow
    const { flow: _flow, category: _category, ...rest } = flow.params
    const href = withQuery(flow.basePath, { ...rest, ...(value ? { flow: value } : {}) })
    startTransition(() => router.push(href, { scroll: false }))
  }

  function toggleColumn(key: string, on: boolean) {
    const next = all.map(c => c.key).filter(k => (k === key ? on : columns.shown.includes(k)))
    document.cookie = cookieAssignment(columnsCookie(columns.kind), formatColumns(next))
    columns.onChange(next)
  }

  return (
    <DropdownMenu.Root dir="rtl">
      <DropdownMenu.Trigger
        aria-label="סינון תנועות"
        aria-description={active ? 'מסנן פעיל' : 'ללא מסנן'}
        className={cn(
          "relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors before:absolute before:-inset-1 before:content-[''] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted",
          active ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-card text-muted-foreground'
        )}
      >
        <ListFilter className="h-4 w-4" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="menu-panel z-50 max-h-[70vh] min-w-52 overflow-y-auto rounded-xl surface-overlay p-1 text-sm text-card-foreground shadow-e2"
        >
          {flow && (
            <>
              <DropdownMenu.Label className={LABEL}>הצג</DropdownMenu.Label>
              <DropdownMenu.RadioGroup value={flow.current ?? 'ALL'} onValueChange={v => pickFlow(v === 'IN' ? 'in' : v === 'OUT' ? 'out' : undefined)}>
                {FLOWS.map(f => (
                  <DropdownMenu.RadioItem key={f.label} value={f.direction ?? 'ALL'} className={ITEM}>
                    <Tick />
                    {f.label}
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
            </>
          )}
          <DropdownMenu.CheckboxItem checked={showIgnored} onCheckedChange={onToggleShowIgnored} className={ITEM}>
            <Tick />
            הצג מוסתרים
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Label className={LABEL}>מיון</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={sort} onValueChange={v => onSort(v as RowSort)}>
            {ROW_SORTS.map(s => (
              <DropdownMenu.RadioItem key={s.key} value={s.key} className={ITEM}>
                <Tick />
                {s.label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Label className={LABEL}>עמודות נוספות</DropdownMenu.Label>
          {all.map(c => (
            <DropdownMenu.CheckboxItem
              key={c.key}
              checked={columns.shown.includes(c.key)}
              // keep the menu open, so several can be ticked in a row
              onSelect={e => e.preventDefault()}
              onCheckedChange={on => toggleColumn(c.key, on === true)}
              className={ITEM}
            >
              <Tick />
              {c.label}
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
