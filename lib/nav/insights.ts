/**
 * The phone's "תובנות" tab: three pages behind one switch, in the iPhone app's order (חיובים קבועים · תחזית · ניתוח).
 * The tab always opens on the recurring charges, whichever page was seen last.
 */
export const INSIGHTS_DEFAULT = '/recurring'

export const INSIGHTS_PAGES = [
  { href: '/recurring', label: 'קבועים', title: 'חיובים קבועים' },
  { href: '/projection', label: 'תחזית' },
  { href: '/analysis', label: 'ניתוח', title: 'ניתוח לפי קטגוריה' },
] as const

/** The insights page the path belongs to (sub-paths included), or null. */
export function insightsPageOf(pathname: string): string | null {
  const hit = INSIGHTS_PAGES.find(p => pathname === p.href || pathname.startsWith(`${p.href}/`))
  return hit ? hit.href : null
}

export function isInsightsActive(pathname: string): boolean {
  return insightsPageOf(pathname) !== null
}
