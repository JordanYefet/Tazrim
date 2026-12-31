import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { DataGroup } from '@/components/settings/groups/data-group'
import { settingsMode } from '@/lib/settings/mode'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'נתונים · הגדרות · תזרים' }

/** ?new=bank|card opens the add-account form. Not in the demo, which has no account management */
export default async function DataTab({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  if (settingsMode().readOnly) redirect('/settings/general')
  const { new: newParam } = await searchParams
  return (
    <div className="settings-arrive space-y-10">
      <DataGroup newParam={newParam} />
    </div>
  )
}
