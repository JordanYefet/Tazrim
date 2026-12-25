'use client'

import { startTransition, useCallback } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { cookieAssignment } from '@/lib/nav/state'
import { LIST_PREFS_COOKIE, formatListPrefs, parseListPrefs, type ListPrefs } from '@/lib/tables/list-prefs'

function savedPrefs(): ListPrefs {
  const pair = document.cookie.split('; ').find(c => c.startsWith(`${LIST_PREFS_COOKIE}=`))
  return parseListPrefs(pair && decodeURIComponent(pair.slice(LIST_PREFS_COOKIE.length + 1)))
}

/**
 * Remembers a choice of the list's filter button and shows it: here, and on every page already fetched ahead
 * (the refresh drops those, or another card would still open with the old choice). `drop`: params the choice
 * replaces, taken out of the address.
 */
export function useSaveListPrefs(): (patch: Partial<ListPrefs>, drop?: string[]) => void {
  const router = useRouter()
  const pathname = usePathname()
  return useCallback(
    (patch, drop = []) => {
      document.cookie = cookieAssignment(LIST_PREFS_COOKIE, formatListPrefs({ ...savedPrefs(), ...patch }))
      const sp = new URLSearchParams(window.location.search)
      const named = drop.filter(k => sp.has(k))
      for (const k of named) sp.delete(k)
      startTransition(() => {
        if (named.length) router.replace(`${pathname}?${sp.toString()}`, { scroll: false })
        router.refresh()
      })
    },
    [router, pathname]
  )
}
