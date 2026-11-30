import type { Metadata } from 'next'
import { AdvancedGroup } from '@/components/settings/groups/advanced-group'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'מתקדם · הגדרות · תזרים' }

export default function AdvancedTab() {
  return <AdvancedGroup />
}
