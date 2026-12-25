'use client'

import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { OPEN_SEARCH_EVENT } from './command-search'

/**
 * Header search, md+ only: opens the ⌘K dialog (with the shortcut hint, which is filled in after mount).
 * Phones have search as a tab (components/layout/bottom-nav.tsx).
 */
export function SearchButton() {
  const [shortcut, setShortcut] = useState('')
  useEffect(() => {
    setShortcut(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K')
  }, [])

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
      data-search-trigger
      aria-label="חיפוש תנועות"
      aria-keyshortcuts="Meta+K Control+K"
      // 36px tall, like the avatar and the period picker beside it in the header
      className="relative hidden h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-muted px-3 text-sm text-muted-foreground transition-colors before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex"
    >
      <Search className="h-4 w-4" aria-hidden />
      <span>חיפוש</span>
      <kbd className="min-w-[2.6rem] rounded border bg-card px-1 text-[0.625rem] leading-4" dir="ltr">
        {shortcut}
      </kbd>
    </button>
  )
}
