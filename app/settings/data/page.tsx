import type { Metadata } from 'next'
import { DataGroup } from '@/components/settings/groups/data-group'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'נתונים · הגדרות · תזרים' }

/** ?new=bank|card opens the add-account form */
export default async function DataTab({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: newParam } = await searchParams
  return (
    <div className="settings-arrive space-y-10">
      <DataGroup newParam={newParam} />
    </div>
  )
}
