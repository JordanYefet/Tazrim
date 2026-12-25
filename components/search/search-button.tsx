'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { OPEN_SEARCH_EVENT } from './command-search'
import { forgetSearch, keepsSearch, readSearchReturn, searchHref } from '@/lib/search/return'

// 36px tall, like the avatar and the period picker beside it in the header
const box =
  'relative flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring before:absolute before:-inset-y-1 before:inset-x-0 before:content-[""]'

/**
 * Header search: on phones a link to /search, on md+ a button that opens the
 * ⌘K dialog (with the shortcut hint, which is filled in after mount). On the
 * account page a search result opened, the phone link leads back to that search
 * (lib/search/return.ts); any other page forgets it.
 */
export function SearchButton() {
  const pathname = usePathname()
  const [shortcut, setShortcut] = useState('')
  const [kept, setKept] = useState('')
  useEffect(() => {
    setShortcut(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K')
  }, [])
  useEffect(() => {
    if (pathname === '/search') return
    if (keepsSearch(pathname)) setKept(readSearchReturn())
    else {
      forgetSearch()
      setKept('')
    }
  }, [pathname])

  return (
    <>
      <Link href={searchHref(pathname, kept)} aria-label="חיפוש" title="חיפוש" className={cn(box, 'w-9 before:-inset-x-1 md:hidden')}>
        <Search className="h-4 w-4" aria-hidden />
      </Link>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
        data-search-trigger
        aria-label="חיפוש תנועות"
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(box, 'hidden px-3 text-sm md:flex')}
      >
        <Search className="h-4 w-4" aria-hidden />
        <span>חיפוש</span>
        <kbd className="min-w-[2.6rem] rounded border bg-card px-1 text-[0.625rem] leading-4" dir="ltr">
          {shortcut}
        </kbd>
      </button>
    </>
  )
}
