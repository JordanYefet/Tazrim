import { redirect } from 'next/navigation'
import { settingsHomeHref } from '@/lib/settings/network-redirect'

/** /settings is its first tab; ?new= and ?recovered=1 (older links) go to the section they open */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(settingsHomeHref(await searchParams))
}
