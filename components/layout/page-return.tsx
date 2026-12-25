'use client'

import { useLayoutEffect } from 'react'
import { usePathname } from 'next/navigation'
import { pageSection } from '@/lib/nav/page-return'

// Sections already shown in this visit (kept for the tab's life, not saved)
const seen = new Set<string>()

/**
 * The first arrival at a section plays the full page entrance (.page-in, 600 ms). Coming back to a section
 * already shown plays a short one (about a quarter second, ENG-173), so a return never feels dead and never
 * waits on the long entrance. Marks <html data-page-return> before the new page paints; globals.css shortens
 * the entrance under it.
 */
export function PageReturn() {
  const pathname = usePathname()
  useLayoutEffect(() => {
    const section = pageSection(pathname)
    const root = document.documentElement
    if (seen.has(section)) root.dataset.pageReturn = ''
    else {
      delete root.dataset.pageReturn
      seen.add(section)
    }
  }, [pathname])
  return null
}
