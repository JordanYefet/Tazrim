import Link from 'next/link'
import { SettingsShell } from '@/components/settings/settings-shell'
import { settingsMode } from '@/lib/settings/mode'
import { visibleTabs } from '@/lib/settings/sections'
import { CURRENT_VERSION, getUpdateCache } from '@/lib/updates/check'
import { isNewer } from '@/lib/updates/version'

export const dynamic = 'force-dynamic'

/**
 * Settings: one header and a tab bar, then the tab (a route each). The layout stays mounted across
 * tabs, so the bar's indicator and the content's entrance can animate (components/settings/settings-shell.tsx).
 * The dot on the first tab: a newer version in the last check's cache (ENG-98), never in the read-only demo.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const mode = settingsMode()
  const newVersion = mode.readOnly
    ? false
    : await getUpdateCache()
        .then(c => !!(c.latest && isNewer(c.latest.version, CURRENT_VERSION)))
        .catch(() => false)
  return (
    <div className="page-in mx-auto max-w-4xl min-w-0 space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">הגדרות</h1>
      <SettingsShell tabs={visibleTabs(mode)} dotOn={newVersion ? 'general' : null}>
        {children}
      </SettingsShell>
      <div className="flex justify-center pb-2">
        <Link
          href="/about"
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-muted-foreground transition-colors duration-quick hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          אודות תזרים
        </Link>
      </div>
    </div>
  )
}
