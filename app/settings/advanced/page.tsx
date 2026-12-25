import type { Metadata } from 'next'
import { AdvancedGroup } from '@/components/settings/groups/advanced-group'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'מתקדם · הגדרות · תזרים' }

export default function AdvancedTab() {
  return (
    <div className="settings-arrive space-y-10">
      <AdvancedGroup />
    </div>
  )
}
