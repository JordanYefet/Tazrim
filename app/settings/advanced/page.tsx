import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AdvancedGroup } from '@/components/settings/groups/advanced-group'
import { settingsMode } from '@/lib/settings/mode'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'מתקדם · הגדרות · תזרים' }

/** Not in the demo, which has none of these sections */
export default function AdvancedTab() {
  if (settingsMode().readOnly) redirect('/settings/general')
  return (
    <div className="settings-arrive space-y-10">
      <AdvancedGroup />
    </div>
  )
}
