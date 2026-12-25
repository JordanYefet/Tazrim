import { Suspense } from 'react'
import Link from 'next/link'
import { Settings2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { formatCurrencyWhole } from '@/lib/utils/currency'
import { settingsAccountsHref } from '@/lib/accounts/routes'
import { AccountSwitcher } from './account-switcher'
import { PeriodSync } from '@/components/layout/period-context'
import type { Period } from '@/lib/period'

/**
 * A period page's heading: title and actions. The period is not
 * repeated here, the header's pickers show it (ENG-64); the page only reports
 * it, so it is remembered across the app (ENG-63). On /banks* and /cards*
 * phones also get account pills under it.
 */
export function PageHeading({
  period,
  title,
  badge,
  children,
}: {
  /** The period this page shows (resolved from the URL, cookie or default) */
  period: Period
  title: string
  badge?: string
  /** Actions at the end of the row */
  children?: React.ReactNode
}) {
  return (
    <div className="space-y-3">
      <PeriodSync year={period.year} month={period.month} />
      {/* At least a button's height, with or without actions, so every page's content
          (the wallet) starts at the same place: nothing shifts between an overview and an account */}
      <div className="flex min-h-[2.375rem] flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {badge && (
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{badge}</span>
            )}
          </div>
        </div>
        {children && <div className="flex items-center gap-2">{children}</div>}
      </div>
      <Suspense fallback={null}>
        <AccountSwitcher />
      </Suspense>
    </div>
  )
}

/**
 * Small "ניהול חשבונות" link to the accounts section of /settings. Icon only on
 * phones, so an overview's heading stays one row, as tall as an account page's:
 * the wallet under it then keeps its place when moving between them.
 */
export function ManageAccountsLink() {
  return (
    <Link
      href={settingsAccountsHref({})}
      aria-label="ניהול חשבונות"
      // Drawn 34px; the hit area is 46px tall and 4px wider each side (the heading's actions are 8px apart, so no overlap)
      className="relative inline-flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 text-sm text-muted-foreground transition-colors before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-[''] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3"
    >
      <Settings2 className="h-4 w-4" aria-hidden />
      <span className="max-sm:sr-only">ניהול חשבונות</span>
    </Link>
  )
}

export interface LegendItem {
  label: string
  /** Any CSS color; use a CSS var so server and client markup match */
  color: string
  /** An amount after the label */
  total?: number
}

/** The dashboard's chart header: title and subtitle, legend at the end. */
export function ChartHeader({
  title,
  subtitle,
  legend,
  oneLine,
  className,
}: {
  title: string
  subtitle?: string
  legend?: LegendItem[]
  /** Desktop: the header never wraps (a long legend scrolls sideways), so the chart under it keeps its place */
  oneLine?: boolean
  className?: string
}) {
  return (
    <div className={cn('mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2', oneLine && 'lg:flex-nowrap', className)}>
      <div className={cn(oneLine && 'lg:shrink-0')}>
        <h2 className="text-base font-semibold">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {legend && legend.length > 0 && (
        <ul className={cn('flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground', oneLine && 'lg:min-w-0 lg:flex-nowrap lg:overflow-x-auto')}>
          {legend.map(item => (
            <li key={item.label} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden />
              {item.label}
              {/* Not between lg and xl: half a narrow desktop has no room for it beside the title */}
              {item.total !== undefined && (
                <span data-money className="font-medium tabular-nums text-foreground lg:max-xl:hidden">{formatCurrencyWhole(item.total)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Card surface used by every chart and list on these pages. */
export const SECTION = 'rounded-xl surface p-4 sm:p-6'

export function EmptyState({
  icon: Icon,
  title,
  text,
  actions,
}: {
  icon: LucideIcon
  title: string
  text: string
  actions?: { href: string; label: string; icon?: LucideIcon; primary?: boolean }[]
}) {
  return (
    <section className="rounded-xl surface border-dashed px-6 py-16 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground text-pretty">{text}</p>
      {actions && actions.length > 0 && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {actions.map(({ href, label, icon: ActionIcon, primary }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,transform] duration-fast active:scale-[0.98]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                primary
                  ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                  : 'border bg-card text-foreground hover:bg-muted'
              )}
            >
              {ActionIcon && <ActionIcon className="h-4 w-4" aria-hidden />}
              {label}
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
