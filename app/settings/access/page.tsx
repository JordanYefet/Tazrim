import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AccessGroup } from '@/components/settings/groups/access-group'
import { settingsMode } from '@/lib/settings/mode'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'אנשים וכספת · הגדרות · תזרים' }

/** ENG-89/90: only with the login on (development and the demo have no people or vault) */
export default async function AccessTab({ searchParams }: { searchParams: Promise<{ recovered?: string; open?: string }> }) {
  if (!settingsMode().auth) redirect('/settings/general')
  const { recovered, open } = await searchParams
  return (
    <div className="settings-arrive space-y-10">
      <AccessGroup recovered={recovered === '1'} open={open === 'device' || open === 'password' ? open : undefined} />
    </div>
  )
}
