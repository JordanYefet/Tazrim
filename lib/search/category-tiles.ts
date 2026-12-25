import type { CategoryMonthly } from '@/lib/insights/category-insights'
import { CARD_PAYMENT_CATEGORY } from '@/lib/insights/bank-categories'

export interface CategoryTile {
  name: string
  /** The year's spending per month: over 12 months for a past year, over the months so far for the current one */
  monthlyAverage: number
}

/**
 * The search page's "לפי קטגוריה" tiles before anything is typed (ENG-171, as the iPhone app's search home):
 * every category with spending in the year, by its average per month, largest first. The card payment bucket
 * is not a category and never shows. `now` decides how many months of the current year have passed.
 */
export function categoryTiles(spent: CategoryMonthly, year: number, now: Date = new Date()): CategoryTile[] {
  const months = year < now.getFullYear() ? 12 : year === now.getFullYear() ? now.getMonth() + 1 : 12
  const tiles: CategoryTile[] = []
  for (const [name, byMonth] of Object.entries(spent)) {
    if (name === CARD_PAYMENT_CATEGORY) continue
    const total = Object.values(byMonth).reduce((s, v) => s + v, 0)
    if (total <= 0) continue
    tiles.push({ name, monthlyAverage: total / months })
  }
  return tiles.sort((a, b) => b.monthlyAverage - a.monthlyAverage || a.name.localeCompare(b.name, 'he'))
}
