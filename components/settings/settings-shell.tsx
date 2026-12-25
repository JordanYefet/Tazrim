'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { cn } from '@/lib/utils/cn'
import { prefersReducedMotion } from '@/lib/a11y/media'
import { arrowTarget, enterOffset, groupOfAnchor, groupOfPath, tabIndex, type SettingsGroup, type SettingsTabDef } from '@/lib/settings/sections'

/** How far the new tab's content travels in (the page's side padding on a phone, so it never reaches past the screen) */
const ENTER_PX = 16
/** The old content's small step away, the other way */
const LEAVE_PX = 6
const ENTER_MS = 300
const LEAVE_MS = 110
/** Strong ease-out (the app's --ease-ui): the first frames move, so the click feels heard */
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'
/** Navigation that has not arrived by now: the old content comes back rather than leave the page empty */
const GIVE_UP_MS = 700

/** How long an anchor waits for its section, and is kept in place while the sections above it come in */
const SETTLE_MS = 15_000
let stopReveal: (() => void) | null = null

/**
 * Put the section an anchor names at the top (below the sticky header: html's scroll-padding) and pulse it.
 * The tab's sections can still be on their way (Suspense): it waits for the section, then holds it in place
 * as the ones above it change height, until the user scrolls, presses or types.
 */
function reveal(hash: string) {
  stopReveal?.()
  let id = hash.replace(/^#/, '')
  try {
    id = decodeURIComponent(id)
  } catch {}
  const panel = document.getElementById('settings-panel')
  if (!id || !panel) return
  let pulsed = false
  const place = () => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ block: 'start', behavior: 'instant' })
    if (pulsed) return
    pulsed = true
    el.removeAttribute('data-flash')
    void el.offsetWidth
    el.setAttribute('data-flash', '')
    el.addEventListener('animationend', () => el.removeAttribute('data-flash'), { once: true })
  }
  place()
  const resized = new ResizeObserver(place)
  resized.observe(panel)
  const timer = window.setTimeout(() => stop(), SETTLE_MS)
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  const stop = () => {
    resized.disconnect()
    window.clearTimeout(timer)
    for (const t of inputs) window.removeEventListener(t, stop)
    if (stopReveal === stop) stopReveal = null
  }
  for (const t of inputs) window.addEventListener(t, stop, { passive: true })
  stopReveal = stop
}

/**
 * The Settings tab bar and the tab under it (one route per tab, so the layout around stays mounted).
 *
 * - The bar: real links. One pill sits behind the selected tab and slides to the new one (a CSS
 *   transition on transform: off the main thread, retargets from where it is when interrupted). Its
 *   place comes from the pathname, so the server render already has it right. A press moves it at
 *   once; the route catches up.
 * - The content: on a tab press the old content steps away and fades (WAAPI, opacity and transform
 *   only); when the new tab arrives it slides in from the side where its tab sits, with a fade. Back
 *   and forward animate the same way. Reduced motion (the system's or Settings → Accessibility)
 *   keeps only a short fade.
 * - An anchor in the address (#egress): after the entrance, scroll to the section and pulse it.
 */
export function SettingsShell({ tabs, dotOn, children }: { tabs: SettingsTabDef[]; dotOn: SettingsGroup | null; children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const group = groupOfPath(pathname)
  const currentIdx = tabIndex(tabs, group)
  // The tab just pressed, until the route arrives: the pill does not wait for the server
  const [pressed, setPressed] = useState<SettingsGroup | null>(null)
  const selectedIdx = pressed ? tabIndex(tabs, pressed) : currentIdx

  const stageRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const prev = useRef<{ path: string; idx: number } | null>(null)
  const own = useRef(false) // the last navigation came from a tab press
  const leaving = useRef<{ anim: Animation; timer: number } | null>(null)
  const idxRef = useRef(currentIdx)
  idxRef.current = currentIdx

  const endLeave = useCallback(() => {
    const l = leaving.current
    if (!l) return
    window.clearTimeout(l.timer)
    leaving.current = null
  }, [])

  /** A tab was pressed (or reached with the keyboard): the old content starts leaving, the pill moves */
  const go = useCallback(
    (to: SettingsTabDef) => {
      const toIdx = tabIndex(tabs, to.id)
      if (to.id === groupOfPath(window.location.pathname)) return
      own.current = true
      setPressed(to.id)
      const el = stageRef.current
      if (!el || prefersReducedMotion() || leaving.current) return
      // The old content steps toward the side the new one will not come from
      const dx = -enterOffset(idxRef.current, toIdx, LEAVE_PX)
      const anim = el.animate(
        [
          { opacity: 1, transform: 'translateX(0)' },
          { opacity: 0, transform: `translateX(${dx}px)` },
        ],
        { duration: LEAVE_MS, easing: EASE, fill: 'forwards' }
      )
      const timer = window.setTimeout(() => {
        // The route has not come: fade the old content back in place
        if (leaving.current?.anim !== anim) return
        leaving.current = null
        anim.reverse()
        own.current = false
        setPressed(null)
      }, GIVE_UP_MS)
      leaving.current = { anim, timer }
    },
    [tabs]
  )

  // The route arrived: the new tab comes in, then an anchor in the address is scrolled to and pulsed
  useLayoutEffect(() => {
    const el = stageRef.current
    const before = prev.current
    prev.current = { path: pathname, idx: currentIdx }
    endLeave()
    setPressed(null)
    const fromTab = own.current
    own.current = false
    const hash = window.location.hash
    // An older link's anchor that lives in another tab (/settings#accounts): move to that tab
    const id = hash.slice(1)
    const owner = id ? groupOfAnchor(id) : null
    if (owner && owner !== group && tabs.some(t => t.id === owner)) {
      router.replace(`/settings/${owner}${window.location.search}${hash}`)
      return
    }
    stopReveal?.()
    if (!el) return
    el.getAnimations().forEach(a => a.cancel())
    if (!before || before.path === pathname) {
      // First paint of Settings: the page's own entrance (.page-in) is enough
      if (hash) requestAnimationFrame(() => reveal(hash))
      return
    }
    // A new tab starts at its top; an anchor goes to its section instead
    if (fromTab && !hash) window.scrollTo({ top: 0, behavior: 'instant' })
    const reduced = prefersReducedMotion()
    const dx = reduced ? 0 : enterOffset(before.idx, currentIdx, ENTER_PX)
    const anim = el.animate(
      reduced || dx === 0
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: `translateX(${dx}px)` },
            { opacity: 1, transform: 'translateX(0)' },
          ],
      { duration: reduced ? 150 : ENTER_MS, easing: EASE, fill: 'backwards' }
    )
    if (hash) anim.finished.then(() => reveal(hash), () => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  useEffect(() => () => {
    endLeave()
    stopReveal?.()
  }, [endLeave])

  // A link to a section of the tab you are on (#phones from inside the network section): the router
  // scrolls there; this adds the pulse, once it has
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href*="#"]') as HTMLAnchorElement | null
      if (!a || a.origin !== window.location.origin || a.pathname !== window.location.pathname || !a.hash) return
      requestAnimationFrame(() => requestAnimationFrame(() => reveal(a.hash)))
    }
    const onHash = () => reveal(window.location.hash)
    document.addEventListener('click', onClick)
    window.addEventListener('hashchange', onHash)
    return () => {
      document.removeEventListener('click', onClick)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  // Arrow keys move between tabs (right-to-left: left is further along); the page follows the focus
  const onKeyDown = (e: React.KeyboardEvent) => {
    const links = Array.from(listRef.current?.querySelectorAll<HTMLAnchorElement>('[role="tab"]') ?? [])
    const from = links.findIndex(l => l === document.activeElement)
    const to = arrowTarget(e.key, from < 0 ? Math.max(selectedIdx, 0) : from, links.length)
    if (to === null) return
    e.preventDefault()
    links[to]?.focus()
    if (tabs[to] && tabs[to].id !== group) {
      go(tabs[to])
      router.push(tabs[to].href, { scroll: false })
    }
  }

  return (
    <div className="space-y-6">
      <div
        ref={listRef}
        role="tablist"
        aria-label="קבוצות הגדרות"
        onKeyDown={onKeyDown}
        className="settings-tabs relative grid gap-0.5 rounded-xl bg-muted p-1"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, '--n': tabs.length, '--i': Math.max(selectedIdx, 0) } as React.CSSProperties}
      >
        {selectedIdx >= 0 && <span aria-hidden className="settings-pill" />}
        {tabs.map((t, i) => {
          const selected = i === selectedIdx
          return (
            <Link
              key={t.id}
              id={`settings-tab-${t.id}`}
              role="tab"
              href={t.href}
              scroll={false}
              aria-selected={selected}
              aria-controls="settings-panel"
              tabIndex={selected || (selectedIdx < 0 && i === 0) ? 0 : -1}
              onClick={() => go(t)}
              className={cn(
                'relative z-10 flex min-h-11 items-center justify-center rounded-lg px-0.5 text-center text-[0.8125rem] font-medium leading-tight transition-[color,transform] duration-quick ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:active:scale-100 sm:text-sm',
                selected ? 'text-foreground' : 'text-muted-foreground hover-fine:hover:text-foreground'
              )}
            >
              {t.label}
              {t.id === dotOn && (
                <span data-dot className="ms-1.5 inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-primary">
                  <span className="sr-only">יש גרסה חדשה</span>
                </span>
              )}
            </Link>
          )
        })}
      </div>
      <div id="settings-panel" role="tabpanel" aria-labelledby={group ? `settings-tab-${group}` : undefined} ref={stageRef} className="min-w-0 space-y-10">
        {children}
      </div>
    </div>
  )
}
