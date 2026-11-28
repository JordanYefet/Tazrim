import type { Metadata } from 'next'
import { GeneralGroup } from '@/components/settings/groups/general-group'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'הגדרות · תזרים' }

export default function GeneralTab() {
  return <GeneralGroup />
}
