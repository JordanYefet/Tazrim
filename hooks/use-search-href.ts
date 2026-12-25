'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useCurrentPeriod } from '@/components/layout/period-context'
import { forgetSearch, keepsSearch, readSearchReturn, searchHref } from '@/lib/search/return'

/**
 * Where the phone's search tab leads. On the account page a search result opened, back to that search
 * (lib/search/return.ts); any other page forgets it.
 */
export function useSearchHref(): string {
  const pathname = usePathname()
  const { year } = useCurrentPeriod()
  const [kept, setKept] = useState('')
  useEffect(() => {
    if (pathname === '/search') return
    if (keepsSearch(pathname)) setKept(readSearchReturn())
    else {
      forgetSearch()
      setKept('')
    }
  }, [pathname])
  return searchHref(pathname, kept, year)
}
