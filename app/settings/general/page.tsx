import type { Metadata } from 'next'
import { GeneralGroup } from '@/components/settings/groups/general-group'
import { settingsMode } from '@/lib/settings/mode'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Metadata {
  return { title: settingsMode().readOnly ? 'תצוגה ונגישות · תזרים' : 'הגדרות · תזרים' }
}

export default function GeneralTab() {
  return (
    <div className="settings-arrive space-y-10">
      <GeneralGroup />
    </div>
  )
}
