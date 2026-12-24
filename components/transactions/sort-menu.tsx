'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ArrowUpDown, Check } from 'lucide-react'
import { DEFAULT_ROW_SORT, ROW_SORTS, type RowSort } from '@/lib/tables/row-sort'

/** "מיון" above a transaction list (ENG-168): date (grouped by day), amount or name. Filled while not the default. */
export function SortMenu({ value, onChange }: { value: RowSort; onChange: (next: RowSort) => void }) {
  const active = value !== DEFAULT_ROW_SORT
  return (
    <DropdownMenu.Root dir="rtl">
      <DropdownMenu.Trigger
        className={
          "relative inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm transition-colors before:absolute before:inset-x-0 before:-inset-y-[7px] before:content-[''] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted " +
          (active ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card text-muted-foreground')
        }
      >
        <ArrowUpDown className="h-3.5 w-3.5" aria-hidden />
        מיון
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="menu-panel z-50 min-w-48 rounded-xl surface-overlay p-1 text-sm text-card-foreground shadow-e2"
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={v => onChange(v as RowSort)}>
            {ROW_SORTS.map(s => (
              <DropdownMenu.RadioItem
                key={s.key}
                value={s.key}
                className="flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none transition-colors data-[highlighted]:bg-muted"
              >
                <span className="flex h-4 w-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </span>
                {s.label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
