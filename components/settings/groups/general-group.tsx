import { Suspense } from 'react'
import pkg from '@/package.json'
import { ThemeSelector } from '@/components/layout/theme-selector'
import { AccessibilitySettings } from '@/components/a11y/accessibility-settings'
import { BackgroundSettings } from '@/components/settings/background-settings'
import { GeneralSettings } from '@/components/settings/general-settings'
import { AdminOnly } from '@/components/settings/admin-only'
import { SettingsCardSkeleton } from '@/components/settings/settings-skeleton'
import { SettingsBlock } from '@/components/settings/settings-block'
import { VersionCard } from '@/components/updates/version-card'
import { viewerIsAdmin } from '@/lib/auth/http'
import { getAppSettingsView } from '@/lib/settings/app-settings'
import { visibleSections } from '@/lib/settings/sections'
import { settingsMode } from '@/lib/settings/mode'
import { getUpdateView } from '@/lib/updates/state'

/** Settings → General: appearance, accessibility, the time zone and sync, updates (each was a page) */
export async function GeneralGroup() {
  const mode = settingsMode()
  const show = new Set(visibleSections('general', mode))
  const admin = await viewerIsAdmin()
  const view = show.has('general') ? await getAppSettingsView() : null
  return (
    <>
      <SettingsBlock id="appearance" title="מראה">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl surface p-4 md:p-6">
            <div className="min-w-0">
              <p className="text-sm font-medium">ערכת נושא</p>
              <p className="text-sm text-muted-foreground">בהיר, כהה, או לפי הגדרות המערכת</p>
            </div>
            <ThemeSelector />
          </div>
          <BackgroundSettings />
        </div>
      </SettingsBlock>
      <SettingsBlock id="accessibility" title="נגישות" description="ההגדרות האלה שלך בלבד. הן נשמרות בחשבון שלך וחלות בכל מכשיר שבו נכנסת.">
        <AccessibilitySettings />
      </SettingsBlock>
      {view && (
        <SettingsBlock id="general" title="כללי" description="אזור הזמן וסנכרון הבנקים. כל שינוי נכנס לתוקף מיד.">
          <AdminOnly admin={admin}>
            <GeneralSettings view={view} />
          </AdminOnly>
        </SettingsBlock>
      )}
      {show.has('updates') && (
        <SettingsBlock id="updates" title="עדכונים" description="הגרסה המותקנת, בדיקה אם יצאה גרסה חדשה ועדכון אליה.">
          <AdminOnly admin={admin}>
            <Suspense fallback={<SettingsCardSkeleton rows={4} className="h-[31rem] md:h-[29rem]" />}>
              <Updates />
            </Suspense>
          </AdminOnly>
        </SettingsBlock>
      )}
    </>
  )
}

/** Asks the update helper (another container), so it comes in on its own and the rest of the tab doesn't wait */
async function Updates() {
  const update = await getUpdateView().catch(() => null)
  return (
    <div className="settings-arrive">
      {update ? (
        <VersionCard initial={update} />
      ) : (
        <p className="rounded-xl surface p-5 text-sm text-muted-foreground">
          גרסה <span dir="ltr" className="tabular-nums">{pkg.version}</span>
        </p>
      )}
    </div>
  )
}
