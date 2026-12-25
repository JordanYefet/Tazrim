import { DEFAULT_ROW_SORT, ROW_SORTS, type RowSort } from './row-sort'

/**
 * What the transaction lists' filter button is set to: the order, "הצג מוסתרים" and, on the bank pages,
 * income / expenses. Remembered in one cookie, so it holds between months, accounts and pages (and the server
 * renders it). Only the button writes it: a link's own `?showIgnored=` or `?flow=` counts for that page alone.
 * The merchant and category filters are not here: they belong to the list they were picked in.
 */
export interface ListPrefs {
  sort: RowSort
  showIgnored: boolean
  flow?: 'in' | 'out'
}

export const LIST_PREFS_COOKIE = 'tazrim_list'

export const DEFAULT_LIST_PREFS: ListPrefs = { sort: DEFAULT_ROW_SORT, showIgnored: false }

/** "amount-desc.1.out": the order, hidden rows shown (1) or not (0), the side (or nothing) */
export function formatListPrefs(p: ListPrefs): string {
  return [p.sort, p.showIgnored ? '1' : '0', p.flow ?? ''].join('.')
}

/** Unknown parts fall back to their defaults */
export function parseListPrefs(value: string | undefined | null): ListPrefs {
  const [sort, hidden, flow] = (value ?? '').split('.')
  return {
    sort: ROW_SORTS.find(s => s.key === sort)?.key ?? DEFAULT_ROW_SORT,
    showIgnored: hidden === '1',
    ...(flow === 'in' || flow === 'out' ? { flow } : {}),
  }
}

interface FilterParams {
  showIgnored?: string
  flow?: string
  category?: string
  search?: string
  tx?: string
}

/**
 * A page's search params with the remembered choices filled in where the URL names none. The side is left out
 * when the URL asks for a category (it belongs to one side already) or for
 * one row (`tx`, or a search result's `search`), which it could hide.
 */
export function withListPrefs<T extends FilterParams>(params: T, prefs: ListPrefs, kind: 'bank' | 'card'): T {
  const out = { ...params }
  if (out.showIgnored === undefined && prefs.showIgnored) out.showIgnored = 'true'
  if (kind === 'bank' && out.flow === undefined && prefs.flow && !out.category && !out.search && !out.tx) out.flow = prefs.flow
  return out
}
