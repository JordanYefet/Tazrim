import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { SettingsSection } from '@/components/settings/settings-section'
import { AdminOnly } from '@/components/settings/admin-only'
import { BackupSettings } from '@/components/settings/backup-settings'
import { isAuthRequired } from '@/lib/auth/config'
import { currentSession, viewerIsAdmin } from '@/lib/auth/http'
import { hasOwnPassword } from '@/lib/auth/household'
import { listCopies } from '@/lib/backup'
import { isReadOnly } from '@/lib/read-only'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'גיבוי ושחזור · תזרים' }

/** Settings → Backup and restore (ENG-95). Not in the read-only demo. */
export default async function BackupPage() {
  if (isReadOnly()) redirect('/settings')
  const auth = isAuthRequired()
  const session = auth ? await currentSession() : null
  const admin = await viewerIsAdmin()
  return (
    <SettingsSection title="גיבוי ושחזור" description="הורדת כל הנתונים לקובץ אחד, ושחזור מקובץ כזה.">
      <AdminOnly admin={admin}>
        <BackupSettings
          confirmIdentity={auth}
          hasPassword={session ? await hasOwnPassword(session.personId) : false}
          initialCopies={admin ? listCopies() : []}
        />
      </AdminOnly>
    </SettingsSection>
  )
}
