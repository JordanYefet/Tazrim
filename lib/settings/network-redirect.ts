import type { SettingsGroup } from './sections'

type Params = Record<string, string | string[] | undefined>

/**
 * Settings is four tabs now (lib/settings/sections.ts). Every older address (a page per section,
 * the old Settings home with its ?new= / ?recovered= and #anchors) answers with a redirect to the
 * tab that holds the section, anchored on it. Query params are kept; browsers carry a #hash across
 * a redirect that has none, which is how /settings#accounts still reaches its tab (the client
 * moves it, components/settings/settings-shell.tsx).
 */

/** Old page segment → the tab and section anchor it became (network's own parts keep their anchor) */
const OLD_PAGES: Record<string, { group: SettingsGroup; anchor?: string }> = {
  appearance: { group: 'general', anchor: 'appearance' },
  accessibility: { group: 'general', anchor: 'accessibility' },
  updates: { group: 'general', anchor: 'updates' },
  accounts: { group: 'data', anchor: 'accounts' },
  backup: { group: 'data', anchor: 'backup' },
  projection: { group: 'data', anchor: 'projection' },
  'import-profiles': { group: 'data', anchor: 'import-profiles' },
  people: { group: 'access', anchor: 'people' },
  vault: { group: 'access', anchor: 'vault' },
  // No anchor: the network section is first, and a #https / #phones the client holds survives
  network: { group: 'advanced' },
  egress: { group: 'advanced', anchor: 'egress' },
  debug: { group: 'advanced', anchor: 'debug' },
  danger: { group: 'advanced', anchor: 'danger' },
  phones: { group: 'advanced', anchor: 'phones' },
  https: { group: 'advanced', anchor: 'https' },
  install: { group: 'advanced', anchor: 'advanced' },
}

/** The segments of OLD_PAGES, for the route that answers them */
export const OLD_SETTINGS_PAGES = Object.keys(OLD_PAGES)

/** The three pages that were folded into the network section only ever carried ?guide= */
const NETWORK_PARTS = new Set(['network', 'phones', 'https', 'install'])

function guideOnly(params: Params): URLSearchParams {
  const guide = params.guide
  return typeof guide === 'string' && /^[a-z-]+$/.test(guide) ? new URLSearchParams({ guide }) : new URLSearchParams()
}

function allParams(params: Params): URLSearchParams {
  const out = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string') out.append(k, v)
    else if (Array.isArray(v)) v.forEach(x => out.append(k, x))
  }
  return out
}

function href(group: SettingsGroup, query: URLSearchParams, anchor?: string): string {
  const q = query.toString()
  return `/settings/${group}${q ? `?${q}` : ''}${anchor ? `#${anchor}` : ''}`
}

/** Where /settings/<segment> goes now, or null when the segment is not an old page */
export function oldPageHref(segment: string, params: Params): string | null {
  const page = OLD_PAGES[segment]
  if (!page) return null
  return href(page.group, NETWORK_PARTS.has(segment) ? guideOnly(params) : allParams(params), page.anchor)
}

/** /settings itself: ?new= opens the add-account form, ?recovered=1 the people section, else the first tab */
export function settingsHomeHref(params: Params): string {
  if (params.new) return href('data', allParams(params), 'accounts')
  if (params.recovered === '1') return href('access', allParams(params), 'people')
  return href('general', allParams(params))
}

/** A link to a part of the network section (phones, https, advanced), keeping ?guide= */
export function networkHref(anchor: 'phones' | 'https' | 'advanced', params: Params): string {
  return href('advanced', guideOnly(params), anchor)
}
