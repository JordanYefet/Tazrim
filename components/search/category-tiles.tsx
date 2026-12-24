import Link from 'next/link'
import { categoryColorOf } from '@/lib/utils/category-colors'
import { categoryIcon } from '@/lib/utils/category-icons'
import { formatCurrencyWhole } from '@/lib/utils/currency'
import { categoryYearHref } from '@/lib/accounts/category-links'
import { UNCATEGORIZED } from '@/lib/insights/bank-categories'
import { toSearchParams } from '@/lib/search/query'
import type { CategoryTile } from '@/lib/search/category-tiles'

/** Where a tile leads: the category's year, or the year's uncategorised rows in a search */
function tileHref(name: string, year: number): string {
  if (name === UNCATEGORIZED) {
    return `/search?${toSearchParams({ uncategorized: true, from: `${year}-01-01`, to: `${year}-12-31` }).toString()}`
  }
  return categoryYearHref(name, { year })
}

/**
 * The search page before anything is typed (ENG-171, as the iPhone app's search home): "לפי קטגוריה", one tile per
 * category in its own colour (darkened under white text), its icon, its name and its average spending per month in
 * the selected year, largest first. A tile opens the category's year.
 */
export function SearchCategoryTiles({ tiles, year }: { tiles: CategoryTile[]; year: number }) {
  return (
    <section aria-labelledby="search-category-tiles" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h2 id="search-category-tiles" className="text-sm font-semibold">לפי קטגוריה</h2>
        <span className="text-xs text-muted-foreground">ממוצע חודשי · {year}</span>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {tiles.map(t => {
          const Icon = categoryIcon(t.name === UNCATEGORIZED ? null : t.name)
          const color = t.name === UNCATEGORIZED ? 'hsl(var(--muted-foreground))' : categoryColorOf(t.name)
          return (
            <li key={t.name}>
              <Link
                href={tileHref(t.name, year)}
                style={{ backgroundColor: `color-mix(in oklch, ${color} 74%, black)` }}
                className="flex h-full min-h-[5.5rem] flex-col justify-between gap-2 rounded-2xl p-3 text-white shadow-sm transition-transform duration-fast ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Icon className="h-5 w-5 opacity-90" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{t.name}</span>
                  <span className="block text-xs opacity-90">
                    <span data-money>{formatCurrencyWhole(t.monthlyAverage)}</span> לחודש
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
