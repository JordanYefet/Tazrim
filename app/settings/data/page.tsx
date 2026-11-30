import type { Metadata } from 'next'
import { DataGroup } from '@/components/settings/groups/data-group'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'נתונים · הגדרות · תזרים' }

/** ?new=bank|card opens the add-account form */
export default async function DataTab({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  return <DataGroup newParam={(await searchParams).new} />
}
