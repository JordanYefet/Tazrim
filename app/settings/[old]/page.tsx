import { notFound, redirect } from 'next/navigation'
import { oldPageHref } from '@/lib/settings/network-redirect'

/** Every Settings page from before the tabs (/settings/accounts, /settings/egress, ...) opens its section in its tab */
export default async function OldSettingsPage({ params, searchParams }: { params: Promise<{ old: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const href = oldPageHref((await params).old, await searchParams)
  if (!href) notFound()
  redirect(href)
}
