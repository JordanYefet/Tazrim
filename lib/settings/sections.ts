/**
 * Settings is one header and four tabs (ENG-142); every tab is a route under /settings and holds
 * the sections that used to be pages of their own. This file is the one list of them: which tab a
 * section lives in, which sections a mode shows (the read-only demo, no login), the order of the
 * tabs, and which way the content moves when you go from one tab to another.
 */

export type SettingsGroup = 'general' | 'data' | 'access' | 'advanced'

export interface SettingsTabDef {
  id: SettingsGroup
  href: string
  label: string
}

/** In reading order: in the right-to-left page the first one sits furthest right */
export const SETTINGS_TABS: readonly SettingsTabDef[] = [
  { id: 'general', href: '/settings/general', label: 'כללי' },
  { id: 'data', href: '/settings/data', label: 'נתונים' },
  { id: 'access', href: '/settings/access', label: 'אנשים וכספת' },
  { id: 'advanced', href: '/settings/advanced', label: 'מתקדם' },
]

export type SettingsSectionId =
  | 'appearance'
  | 'accessibility'
  | 'general'
  | 'updates'
  | 'accounts'
  | 'backup'
  | 'projection'
  | 'import-profiles'
  | 'people'
  | 'vault'
  | 'topology'
  | 'network'
  | 'egress'
  | 'signin'
  | 'ask'
  | 'debug'
  | 'danger'

/** The sections of each tab, top to bottom (the danger zone is always last of the last) */
export const GROUP_SECTIONS: Record<SettingsGroup, readonly SettingsSectionId[]> = {
  general: ['appearance', 'accessibility', 'general', 'updates'],
  data: ['accounts', 'backup', 'projection', 'import-profiles'],
  access: ['people', 'vault'],
  advanced: ['topology', 'network', 'egress', 'signin', 'ask', 'debug', 'danger'],
}

export interface SettingsMode {
  /** The public demo: nothing is saved, so only how the app looks (kept in this browser) */
  readOnly: boolean
  /** The login is on (people and the vault exist only then) */
  auth: boolean
}

/** Sections that do not exist in a mode. The demo keeps appearance and accessibility: visitors have no other way to them */
export function sectionVisible(id: SettingsSectionId, mode: SettingsMode): boolean {
  switch (id) {
    case 'general':
    case 'updates':
    case 'accounts':
    case 'backup':
    case 'projection':
    case 'import-profiles':
    case 'topology':
    case 'network':
    case 'egress':
    case 'signin':
    case 'ask':
    case 'debug':
    case 'danger':
      return !mode.readOnly
    case 'people':
    case 'vault':
      return mode.auth
    default:
      return true
  }
}

export function visibleSections(group: SettingsGroup, mode: SettingsMode): SettingsSectionId[] {
  return GROUP_SECTIONS[group].filter(id => sectionVisible(id, mode))
}

/** A tab with no section in this mode is not shown; the rest keep their order */
export function visibleTabs(mode: SettingsMode): SettingsTabDef[] {
  return SETTINGS_TABS.filter(t => visibleSections(t.id, mode).length > 0)
}

/** The tab a section lives in */
export function groupOf(id: string): SettingsGroup | null {
  for (const g of Object.keys(GROUP_SECTIONS) as SettingsGroup[]) if ((GROUP_SECTIONS[g] as readonly string[]).includes(id)) return g
  return null
}

/**
 * Anchors that are not a section's own id: parts inside the network section (older links to the
 * phones, HTTPS and installation pages), and the old one-page Settings' #danger-zone.
 */
const ANCHOR_ALIASES: Record<string, SettingsGroup> = {
  phones: 'advanced',
  https: 'advanced',
  guides: 'advanced',
  advanced: 'advanced',
  'danger-zone': 'advanced',
}

/** The tab an anchor (#egress, #phones, #danger-zone) belongs to, or null for one that isn't Settings' */
export function groupOfAnchor(anchor: string): SettingsGroup | null {
  return groupOf(anchor) ?? ANCHOR_ALIASES[anchor] ?? null
}

/** The tab a pathname is on (/settings/data → 'data'), or null */
export function groupOfPath(pathname: string): SettingsGroup | null {
  const seg = pathname.split(/[?#]/)[0].replace(/\/+$/, '').split('/')[2]
  return SETTINGS_TABS.find(t => t.id === seg)?.id ?? null
}

/** Position of a tab in the shown list; -1 when it is not shown */
export function tabIndex(tabs: readonly SettingsTabDef[], group: SettingsGroup | null): number {
  return group ? tabs.findIndex(t => t.id === group) : -1
}

/**
 * Which way the new tab's content comes from, in screen pixels along x: going to a tab further
 * along the list (further left in the right-to-left bar) it comes in from the left (negative),
 * going back it comes in from the right. Zero when either end is unknown or it is the same tab.
 */
export function enterOffset(from: number, to: number, distance: number): number {
  if (from < 0 || to < 0 || from === to) return 0
  return to > from ? -distance : distance
}

/** The tab one step along from `from` for an arrow key in a right-to-left bar; ArrowLeft is further along */
export function arrowTarget(key: string, from: number, count: number): number | null {
  if (count < 1) return null
  switch (key) {
    case 'ArrowLeft':
      return Math.min(from + 1, count - 1)
    case 'ArrowRight':
      return Math.max(from - 1, 0)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
