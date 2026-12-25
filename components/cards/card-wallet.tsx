'use client'

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { AccountMini, BankElement, PaymentCard } from '@/components/accounts/account-element'
import { AppDialog } from '@/components/ui/app-dialog'
import { RollingNumber } from '@/components/ui/rolling-number'
import { cardLabel } from '@/lib/accounts/brands'
import { withQuery } from '@/lib/accounts/routes'
import { periodQuery } from '@/lib/period'
import { EASE, LAND_AT, MOTION } from '@/lib/motion'
import { useCurrentPeriod } from '@/components/layout/period-context'
import { UNDER_REACH, faceLook, prebakeGlass, requestGlassBake, showGlassAt, type Placement } from '@/components/glass/glass-bakery'
import { overlaps, type UnderFace } from '@/lib/glass/under'
import { formatNet } from '@/lib/utils/currency'
import {
  MORE_ID,
  closedPlacements,
  closedPocketTransform,
  POCKET_HEIGHT_CQW,
  placements,
  pocketTop,
  predictCardPlacement,
  springSamples,
  springResponseFor,
  stackLayout,
  translateYOf,
  walletModeFor,
  walletVars,
  type CardPlacement,
  type WalletMode,
} from '@/lib/cards/wallet-motion'
import { prefersReducedMotion } from '@/lib/a11y/media'

/*
 * The card wallet (ENG-56). app/cards/layout.tsx mounts it once for /cards and
 * /cards/<id>, so the same card elements stay on screen across the two pages
 * and simply move: the stack on /cards, one card open on a card's page.
 * app/banks/layout.tsx mounts the same wallet for the bank accounts
 * (`kind="banks"`): bank elements in a navy pocket on /banks, one open on its page.
 *
 * Motion: the real elements, transform and opacity only, with WAAPI and a
 * spring sampled into keyframes joined by linear steps (compositor-run in
 * every browser, so a busy main thread does not stall it; Safari runs a
 * linear() easing on the main thread, where the new page's render made the
 * card stutter). Every retarget starts from the on-screen value,
 * so a reversal mid-flight never jumps. A tap moves the card at once; the
 * route's data streams in behind it (the page content eases in when ready).
 * The URL is the source of truth, so browser back / forward animate too.
 * prefers-reduced-motion: every change is instant.
 */

/** What the wallet holds: credit cards (/cards) or bank accounts (/banks) */
export type WalletKind = 'cards' | 'banks'

const BASE: Record<WalletKind, string> = { cards: '/cards', banks: '/banks' }

export interface WalletCard {
  id: string
  /** The card's page, without query (the period is added here) */
  path: string
  provider: string
  name: string
  lastFour: string | null
  network: string | null
  color: string
  /** Account.color (ENG-66) */
  colorChoice: string | null
  archived: boolean
  /** A card's billing day of the month (lib/accounts/billing-day.ts), on its face; null for banks or a card with no statements */
  billingDay: number | null
}

// Settles on the page beat (MOTION.page): the content fade, the numbers' roll
// and the charts land with the card (motion tokens, lib/motion.ts)
export const SPRING = springSamples(0.92, springResponseFor(MOTION.page, 0.92))

/** A matrix between two, component by component (exact for the wallet's translate + scale). */
function mixMatrix(a: DOMMatrix, b: DOMMatrix, p: number): string {
  const m = (x: number, y: number) => x + (y - x) * p
  return new DOMMatrix([
    m(a.m11, b.m11), m(a.m12, b.m12), m(a.m13, b.m13), m(a.m14, b.m14),
    m(a.m21, b.m21), m(a.m22, b.m22), m(a.m23, b.m23), m(a.m24, b.m24),
    m(a.m31, b.m31), m(a.m32, b.m32), m(a.m33, b.m33), m(a.m34, b.m34),
    m(a.m41, b.m41), m(a.m42, b.m42), m(a.m43, b.m43), m(a.m44, b.m44),
  ]).toString()
}

/** The spring as keyframes, one per sample: `frame(p)` gives the values at spring progress p. */
function springFrames(frame: (p: number) => Keyframe): Keyframe[] {
  const last = SPRING.progress.length - 1
  return SPRING.progress.map((p, i) => ({ ...frame(p), offset: i / last }))
}

/** The vertical carry (`translate`) along the spring, from one offset to another, in px. */
function carryFrames(from: number, to: number): Keyframe[] {
  return springFrames(p => ({ translate: `0 ${from + (to - from) * p}px` }))
}
// The one deliberate stagger: the other cards follow the chosen one by a hair
const STAGGER_MS = 24

/**
 * Calls `land` when an animation is LAND_AT through (or at once without one),
 * so what appears on the moving card lands with it rather than after it.
 */
function whenLanding(anim: Animation | null, land: () => void, duration = SPRING.duration) {
  if (!anim) return land()
  const timer = window.setTimeout(land, duration * LAND_AT)
  anim.addEventListener('cancel', () => window.clearTimeout(timer))
}
const INTENT_EVENT = 'tazrim:wallet-route'

/** Tell the wallet where a navigation is going, so it can move before the page arrives. */
export function announceWalletRoute(href: string) {
  window.dispatchEvent(new CustomEvent(INTENT_EVENT, { detail: href }))
}

function isPlainClick(e: MouseEvent) {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}

/**
 * A Link into or out of the wallet (stack rows, the phone pills, the back
 * link): the wallet starts moving on tap. `wallet={false}` makes it a plain Link.
 */
export function WalletLink({
  href,
  wallet = true,
  className,
  children,
  ref,
  ...rest
}: {
  href: string
  wallet?: boolean
  className?: string
  children: ReactNode
  ref?: Ref<HTMLAnchorElement>
  'aria-label'?: string
  'aria-current'?: 'page' | undefined
}) {
  return (
    <Link
      ref={ref}
      href={href}
      className={className}
      scroll={wallet ? false : undefined}
      onClick={e => {
        if (wallet && isPlainClick(e)) announceWalletRoute(href)
      }}
      {...rest}
    >
      {children}
    </Link>
  )
}

/** The `translate` that carries a card across a move of the wallet box on the page, in px (see shiftCard). */
function currentShift(el: HTMLElement): number {
  return translateYOf(getComputedStyle(el).translate)
}

function moveCard(el: HTMLElement, to: CardPlacement, opts: { delay?: number }): Animation | null {
  const cs = getComputedStyle(el)
  // Starts where the card is on screen: its transform, plus any carry (shiftCard)
  // folded in, so moving it again mid-carry never jumps
  const from = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform)
  from.m42 += currentShift(el)
  const fromOpacity = cs.opacity
  for (const a of el.getAnimations()) a.cancel()
  el.style.translate = ''
  el.style.transform = to.transform
  el.style.opacity = String(to.opacity)
  // Glass on a moving card (ENG-72): its baked bitmap travels with it; it is baked again once the card settles
  requestGlassBake()
  if (prefersReducedMotion()) return null
  el.style.willChange = 'transform, opacity, translate'
  // A card appearing or leaving finishes its fade in the first 30% of the
  // motion: half-transparent cards would show the stacked cards through
  // each other. The transform runs the whole spring.
  const fades = Math.abs(Number(fromOpacity) - to.opacity) > 0.01
  // Where it is going, resolved (its container units) from the style just set
  const target = new DOMMatrix(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform)
  const a = Number(fromOpacity)
  const anim = el.animate(
    springFrames(p => ({
      transform: mixMatrix(from, target, p),
      opacity: String(fades ? a + (to.opacity - a) * Math.min(1, p / 0.3) : to.opacity),
    })),
    { duration: SPRING.duration, delay: opts.delay ?? 0, fill: 'backwards' }
  )
  anim.addEventListener('finish', () => {
    if (!el.getAnimations().length) el.style.willChange = ''
  })
  return anim
}

/** One card's page to another's: the cards trade places where the open card is, nothing travels */
const SWAP_MS = MOTION.base

/**
 * Switching straight from one open card to another (ENG-56 follow-up): the
 * chosen card fades in over the open one, in place, instead of rising from
 * below; the card it covers stays opaque under it (half-transparent cards
 * would show through each other) and goes to its hidden place once covered.
 * Returns null when the card can't swap in place (it is on screen elsewhere,
 * mid-motion), so the caller moves it instead.
 */
function swapCard(el: HTMLElement, to: CardPlacement, role: 'in' | 'out'): Animation | null | undefined {
  const cs = getComputedStyle(el)
  const fromOpacity = Number(cs.opacity)
  if (role === 'in' && fromOpacity > 0.01) return undefined
  const from = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform)
  from.m42 += currentShift(el)
  for (const a of el.getAnimations()) a.cancel()
  el.style.translate = ''
  el.style.transform = to.transform
  el.style.opacity = String(to.opacity)
  requestGlassBake()
  if (prefersReducedMotion()) return null
  el.style.willChange = 'opacity'
  const anim = el.animate(
    role === 'in'
      ? [{ opacity: 0 }, { opacity: String(to.opacity) }]
      : // Held where it was, fully shown, until the new card covers it
        [
          { transform: from.toString(), opacity: String(fromOpacity) },
          { transform: from.toString(), opacity: String(fromOpacity) },
        ],
    { duration: SWAP_MS, easing: EASE.ui, fill: 'backwards' }
  )
  anim.addEventListener('finish', () => {
    if (!el.getAnimations().length) el.style.willChange = ''
  })
  return anim
}

const SHIFT_ID = 'wallet-shift'

/** Below lg the shell is one column: the switch, the figures and the rest are all under the wallet */
const PHONE_QUERY = '(max-width: 1023.98px)'
const BELOW = '.wallet-shell__switch, .wallet-shell__beside, .wallet-shell__rest'
const SLIDE_ID = 'wallet-slide'
/**
 * Phones: the box changed height with the mode (an open card's box is the card's
 * height, the stack's is taller; lib/cards/wallet-motion.ts, OPEN_Y). The page
 * under the wallet is already in its new place: it starts `by` px from there and
 * slides in on the cards' spring, so it moves with the card rather than jumping.
 * `translate` only (no layout per frame; the page's own entrance uses `transform`).
 */
function slideBelow(box: HTMLElement, by: number) {
  if (prefersReducedMotion()) return
  const shell = box.closest('.wallet-shell')
  if (!shell) return
  for (const el of shell.querySelectorAll<HTMLElement>(BELOW)) {
    // From where it is on screen now (a slide still running carries on from there)
    const from = translateYOf(getComputedStyle(el).translate) + by
    el.getAnimations().find(a => a.id === SLIDE_ID)?.cancel()
    if (Math.abs(from) < 0.5) continue
    el.animate(carryFrames(from, 0), { id: SLIDE_ID, duration: SPRING.duration, fill: 'backwards' })
  }
}
/** Each part's top on the page at the last render, without any slide that was running (recordBelow) */
const belowTops = new WeakMap<HTMLElement, number>()
const layoutTop = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY - translateYOf(getComputedStyle(el).translate)
/** Notes where each part under (and beside) the wallet sits, for slideBelowFrom at the next change */
function recordBelow(box: HTMLElement) {
  const shell = box.closest('.wallet-shell')
  if (!shell) return
  for (const el of shell.querySelectorAll<HTMLElement>(BELOW)) belowTops.set(el, layoutTop(el))
}
/**
 * The wallet opened or closed on the same page: each part under it starts where it was (recordBelow) and slides
 * to its new place on the cards' spring. A part that stayed (a desktop's figures, in the wallet's row) doesn't move.
 */
function slideBelowFrom(box: HTMLElement) {
  if (prefersReducedMotion()) return
  const shell = box.closest('.wallet-shell')
  if (!shell) return
  for (const el of shell.querySelectorAll<HTMLElement>(BELOW)) {
    const was = belowTops.get(el)
    if (was === undefined) continue
    const by = was - layoutTop(el)
    if (Math.abs(by) < 0.5) continue
    const from = translateYOf(getComputedStyle(el).translate) + by
    el.getAnimations().find(a => a.id === SLIDE_ID)?.cancel()
    if (Math.abs(from) < 0.5) continue
    el.animate(carryFrames(from, 0), { id: SLIDE_ID, duration: SPRING.duration, fill: 'backwards' })
  }
}
/** Each running carry's offsets (px), so a foreseen box move can carry it on */
const shifts = new WeakMap<Animation, { from: number; to: number }>()

/**
 * Carries a card (or the pocket) across a move of the wallet box on the page,
 * with `translate` (applied outside the transform), so the card's own motion
 * keeps running untouched: no restart, no lost scale. `by` is how far the box
 * just moved (the card is held where it was on screen); `to` is where the
 * carry rests: 0 (its place in the box), or, ahead of a box move about to
 * happen, that move. Eases on the wallet's spring.
 */
function shiftCard(el: HTMLElement, { by = 0, to = 0 }: { by?: number; to?: number }) {
  // Where the carry is on screen now, before its resting value changes
  const from = currentShift(el) - by
  el.style.translate = Math.abs(to) < 0.5 ? '' : `0 ${to}px`
  const running = el.getAnimations().find(a => a.id === SHIFT_ID)
  const range = running && shifts.get(running)
  // The box moved as foreseen (the carry ahead was heading for this): the
  // same carry runs on in the box's new place, at the same speed (no hitch)
  if (by && running && range && Math.abs(range.to - by - to) < 1 && running.effect instanceof KeyframeEffect) {
    const next = { from: range.from - by, to }
    running.effect.setKeyframes(carryFrames(next.from, next.to))
    shifts.set(running, next)
    return
  }
  running?.cancel()
  if (Math.abs(from - to) < 0.5) return
  requestGlassBake()
  if (prefersReducedMotion()) return
  el.style.willChange = 'transform, opacity, translate'
  const anim = el.animate(carryFrames(from, to), { id: SHIFT_ID, duration: SPRING.duration, fill: 'backwards' })
  shifts.set(anim, { from, to })
  anim.addEventListener('finish', () => {
    if (!el.getAnimations().length) el.style.willChange = ''
  })
}

/** The open card's period total, published by its page (the layout gets no search params). */
export interface HeroTotal {
  accountId: string
  value: number
  label: string
  /** A bank account's balance (after the period's latest row), month-end trend and the period's net */
  bank?: { latest?: { balance: number; date: string }; trend: number[]; net?: PeriodNet }
}

/** The period's net (income minus expenses) and what it covers ("נטו בנובמבר") */
export interface PeriodNet {
  value: number
  label: string
}

const HeroTotalContext = createContext<Dispatch<SetStateAction<HeroTotal | null>>>(() => {})

/**
 * Rendered by a card's page: puts the period total on the open card. A new
 * period updates it in place (the digits roll); the wallet drops it when the
 * card closes or another card opens, so a stale total is never shown.
 */
export function CardHeroTotal({ accountId, value, label }: HeroTotal) {
  const set = useContext(HeroTotalContext)
  useLayoutEffect(() => {
    set({ accountId, value, label })
  }, [set, accountId, value, label])
  return null
}

/**
 * Rendered by a bank account's page: puts the period's balance and trend on
 * the open bank element (the wallet in app/banks/layout.tsx), like CardHeroTotal.
 */
export function BankHeroBalance({
  accountId,
  latest,
  trend,
  net,
}: {
  accountId: string
  latest?: { balance: number; date: string }
  trend: number[]
  /** At the foot of the face, where /banks has it on the pocket */
  net?: PeriodNet
}) {
  const set = useContext(HeroTotalContext)
  const key = JSON.stringify([latest, trend, net])
  useLayoutEffect(() => {
    set({ accountId, value: latest?.balance ?? 0, label: '', bank: { latest, trend, net } })
    // `key` stands for latest, trend and net (new objects on every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, accountId, key])
  return null
}

const StackTotalContext = createContext<Dispatch<SetStateAction<number | null>>>(() => {})
const StackNetContext = createContext<Dispatch<SetStateAction<PeriodNet | null>>>(() => {})

/**
 * Rendered by /cards: puts the period's total across all cards on the leather
 * pocket (round 7). A new period updates it in place (the digits roll); the
 * wallet drops it when the stack closes, so a stale total never shows.
 */
export function CardStackTotal({ value, net }: { value: number; /** /banks: the period's net, at the pocket's foot */ net?: PeriodNet }) {
  const set = useContext(StackTotalContext)
  const setNet = useContext(StackNetContext)
  useLayoutEffect(() => {
    set(value)
  }, [set, value])
  const netValue = net?.value
  const netLabel = net?.label
  useLayoutEffect(() => {
    setNet(netValue === undefined || netLabel === undefined ? null : { value: netValue, label: netLabel })
  }, [setNet, netValue, netLabel])
  return null
}

export function CardWallet({
  cards,
  kind = 'cards',
  children,
}: {
  cards: WalletCard[]
  kind?: WalletKind
  children: ReactNode
}) {
  const base = BASE[kind]
  const pathname = usePathname()
  const router = useRouter()
  const [intent, setIntent] = useState<string | null>(null)
  const [heroTotal, setHeroTotal] = useState<HeroTotal | null>(null)
  const [stackTotal, setStackTotal] = useState<number | null>(null)
  const [stackNet, setStackNet] = useState<PeriodNet | null>(null)

  const info = useMemo(() => cards.map(c => ({ id: c.id, archived: c.archived })), [cards])
  const routeMode = walletModeFor(pathname, info, base)
  const mode = intent ? walletModeFor(intent, info, base) : routeMode
  // Keep the open card while the stack is shown elsewhere (no flicker on a stray intent)
  const visibleMode: WalletMode = mode.kind === 'none' ? routeMode : mode

  // The period on screen (URL first, else the remembered one, ENG-63), so the
  // cards' links and prefetches always name it
  const current = useCurrentPeriod()
  const period: Record<string, string> = useMemo(() => periodQuery(current), [current])

  // A tap (here or on a pill / list row / back link) moves the wallet at once
  useEffect(() => {
    function onIntent(e: Event) {
      const href = (e as CustomEvent<string>).detail
      setIntent(href)
      if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }
    window.addEventListener(INTENT_EVENT, onIntent)
    return () => window.removeEventListener(INTENT_EVENT, onIntent)
  }, [])
  // The route caught up (or back / forward moved it): the URL decides again
  useEffect(() => {
    setIntent(null)
  }, [pathname])

  // Every card's page (and the stack) is one tap away: fetch them ahead
  useEffect(() => {
    router.prefetch(withQuery(base, period))
    for (const c of cards) router.prefetch(withQuery(c.path, period))
  }, [router, cards, period, base])

  // Between a tap and the page it opens, the page on screen is the old one: its
  // figures and rows dim a little (app/globals.css), as on a period change; the
  // wallet itself is already moving and stays as it is. A tap on the page already
  // shown sets an intent but goes nowhere, so it does not dim.
  const pending = intent !== null && new URL(intent, 'http://x').pathname !== pathname

  if (routeMode.kind === 'none') return <>{children}</>

  return (
    <HeroTotalContext.Provider value={setHeroTotal}>
    <StackTotalContext.Provider value={setStackTotal}>
    <StackNetContext.Provider value={setStackNet}>
    <div className="wallet-shell mx-auto max-w-7xl" data-pending={pending || undefined} aria-busy={pending || undefined}>
      {children}
      <div className="wallet-shell__wallet">
        {/* The box's height is CSS (lib/cards/wallet-motion.ts, OPEN_Y): it follows the
            cards (one card tall when open or closed, the stack's when the stack is open)
            and the page under it slides with them (slideBelow, slideBelowFrom) */}
        <Wallet
          kind={kind}
          cards={cards}
          mode={visibleMode}
          heightMode={routeMode}
          period={period}
          heroTotal={heroTotal}
          setHeroTotal={setHeroTotal}
          stackTotal={stackTotal}
          setStackTotal={setStackTotal}
          stackNet={stackNet}
        />
      </div>
    </div>
    </StackNetContext.Provider>
    </StackTotalContext.Provider>
    </HeroTotalContext.Provider>
  )
}

/**
 * Where the wallet box's top sits on the document in each mode, learned as
 * the pages are visited (the stack page and a card's page have different
 * headings), per wallet width. Used to bake glass for a card's next place
 * ahead of time (ENG-72).
 */
const learnedBoxTop = new Map<string, number>()
const boxKey = (kind: WalletMode['kind'], width: number) => `${kind}:${Math.round(width)}`

function Wallet({
  kind,
  cards,
  mode,
  heightMode,
  period,
  heroTotal,
  setHeroTotal,
  stackTotal,
  setStackTotal,
  stackNet,
}: {
  kind: WalletKind
  cards: WalletCard[]
  mode: WalletMode
  heightMode: WalletMode
  period: Record<string, string>
  heroTotal: HeroTotal | null
  setHeroTotal: Dispatch<SetStateAction<HeroTotal | null>>
  stackTotal: number | null
  setStackTotal: Dispatch<SetStateAction<number | null>>
  stackNet: PeriodNet | null
}) {
  // Back to front: the first (oldest) card is in front, so it comes last. Past three, the
  // front three stand in the pocket and a "+N" tab at the back holds the rest (stackLayout)
  const active = useMemo(() => cards.filter(c => !c.archived).map(c => c.id).reverse(), [cards])
  const { order: stackOrder, overflow } = useMemo(() => stackLayout(active), [active])
  const [moreOpen, setMoreOpen] = useState(false)
  const info = useMemo(() => cards.map(c => ({ id: c.id, archived: c.archived })), [cards])
  const place = useMemo(() => placements(mode, info, stackOrder), [mode, info, stackOrder])
  // As the iPhone app (ENG-178; desktop too since ENG-179): the stack rests closed, every card inside the pocket and
  // only the front card's face in the notch; it arrives spread and tucks in, a tap opens it, a tap on the pocket
  // closes it again
  const [closed, setClosed] = useState(false)
  const isClosed = mode.kind === 'stack' && closed
  const closedPlace = useMemo(() => closedPlacements(place, stackOrder), [place, stackOrder])

  // Server render and first paint use the first mode's positions as React
  // styles; after that the positions are driven imperatively (so React never
  // overwrites a running animation's starting point).
  const [initial] = useState(() => place)
  const elements = useRef(new Map<string, HTMLDivElement>())
  const boxRef = useRef<HTMLDivElement>(null)
  // The leather pocket: in place for the stack, dropped away and faded on a card's page
  const pocketRef = useRef<HTMLDivElement>(null)
  // While the pocket fades away its total keeps the last figure (no roll to 0 behind the fade)
  const [lastStackTotal, setLastStackTotal] = useState(0)
  if (stackTotal !== null && stackTotal !== lastStackTotal) setLastStackTotal(stackTotal)
  const pocketPlace = (m: WalletMode): CardPlacement => ({
    transform: m.kind === 'stack' ? 'translate3d(0, 0, 0)' : 'translate3d(0, 28px, 0)',
    opacity: m.kind === 'stack' ? 1 : 0,
    hidden: m.kind !== 'stack',
    zIndex: cards.length + 1,
    front: false,
  })
  const closedPocket = (): CardPlacement => ({ ...pocketPlace({ kind: 'stack' }), transform: closedPocketTransform(stackOrder.length) })
  const [initialPocket] = useState(() => pocketPlace(mode))
  const lastMode = useRef(mode)
  const lastTop = useRef<number | null>(null)
  // The box's height at the last render (phones: it follows the mode, see slideBelow)
  const lastBoxHeight = useRef<number | null>(null)
  // The open card shows its total as it lands (from LAND_AT of its motion), and hides it as soon as it moves
  const [settledId, setSettledId] = useState<string | null>(mode.kind === 'open' ? mode.id : null)

  // Glass cards (ENG-72): each card's glass is baked ahead for its stack and
  // open places, so whichever card is chosen has its glass from the first frame
  const glassHost = (id: string) => elements.current.get(id)?.querySelector<HTMLElement>('.acct-face[data-glass]') ?? null
  const boxFor = (m: WalletMode) => {
    const b = boxRef.current
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.left + window.scrollX, y: learnedBoxTop.get(boxKey(m.kind, r.width)) ?? r.top + window.scrollY, width: r.width }
  }
  // The open card sits at the top of the box (OPEN_Y), on every screen
  const openAtTop = () => true
  // Where a card's glass will be in a mode, with the cards behind it there (ENG-81): in the
  // stack, the cards before it in stackOrder that reach under it; open, none (they are hidden)
  const glassPlacement = (m: WalletMode, id: string, box: { x: number; y: number; width: number }): Placement | null => {
    const p = predictCardPlacement(m, id, stackOrder, box, openAtTop())
    if (!p || m.kind !== 'stack') return p
    const near = { x: p.rect.x - UNDER_REACH, y: p.rect.y - UNDER_REACH, width: p.rect.width + 2 * UNDER_REACH, height: p.rect.height + 2 * UNDER_REACH }
    const under: UnderFace[] = []
    for (const other of stackOrder.slice(0, stackOrder.indexOf(id))) {
      const op = predictCardPlacement(m, other, stackOrder, box, openAtTop())
      const face = elements.current.get(other)?.querySelector<HTMLElement>('.acct-face')
      const look = face && faceLook(face)
      if (op && look && overlaps(op.rect, near)) under.push({ rect: op.rect, radius: look.radius * op.scaleX, colors: look.colors })
    }
    return { ...p, under }
  }

  // Mode changed: move every card from where it is now to its new place
  useLayoutEffect(() => {
    const prev = lastMode.current
    lastMode.current = mode
    if (prev.kind === mode.kind && (prev.kind !== 'open' || mode.kind !== 'open' || prev.id === mode.id)) return
    // The total belongs to one card: drop another card's (a page that already
    // published this card's total, e.g. on back / forward, keeps it)
    const openId = mode.kind === 'open' ? mode.id : null
    setHeroTotal(t => (t && t.accountId === openId ? t : null))
    // The pocket's total belongs to the stack on screen: drop it when the stack closes
    if (mode.kind !== 'stack') setStackTotal(null)
    setSettledId(null)
    // Phones: the box took the new mode's height; the page under it slides with the cards (a desktop's new
    // page beside and under the wallet arrives with its own entrance)
    const shrinking = boxRef.current
    if (shrinking && lastBoxHeight.current !== null && window.matchMedia(PHONE_QUERY).matches) {
      const by = lastBoxHeight.current - shrinking.offsetHeight
      if (Math.abs(by) >= 0.5) slideBelow(shrinking, by)
    }
    // The pocket drops away with the other cards (or rises back with them)
    if (pocketRef.current) moveCard(pocketRef.current, pocketPlace(mode), {})
    // Glass cards show the glass baked for where they are going, from the start of the motion
    const nextBox = boxFor(mode)
    if (nextBox) {
      for (const c of cards) {
        const host = glassHost(c.id)
        const to = host && glassPlacement(mode, c.id, nextBox)
        if (host && to) showGlassAt(host, to)
      }
    }
    // Leaving the stack, the cards nearest the chosen one go first; coming back, the same
    const order = mode.kind === 'open' ? [...stackOrder].reverse() : stackOrder
    // A card's page to another card's page: swap in place (swapCard)
    const swapFrom = prev.kind === 'open' && mode.kind === 'open' ? prev.id : null
    let k = 0
    for (const id of order) {
      const el = elements.current.get(id)
      const to = place.get(id)
      if (!el || !to) continue
      const moving = mode.kind === 'open' ? id === mode.id : prev.kind === 'open' && id === prev.id
      const swapped = swapFrom && (id === openId || id === swapFrom) ? swapCard(el, to, id === openId ? 'in' : 'out') : undefined
      const anim = swapped !== undefined ? swapped : moveCard(el, to, { delay: moving ? 0 : STAGGER_MS * k++ })
      if (openId && id === openId) {
        whenLanding(anim, () => setSettledId(openId), swapped !== undefined ? SWAP_MS : SPRING.duration)
      }
    }
    for (const c of cards) {
      if (stackOrder.includes(c.id)) continue
      const el = elements.current.get(c.id)
      const to = place.get(c.id)
      if (el && to) moveCard(el, to, {})
    }
    // Ahead of the route (a tap): if the box is known to sit elsewhere in the
    // new mode (the pages' headings differ), the cards head straight for their
    // place there; when the route arrives and the box moves, the carry is
    // already there (the effect below), so there is no second motion
    const box = boxRef.current
    if (box && heightMode.kind !== mode.kind && !prefersReducedMotion()) {
      const r = box.getBoundingClientRect()
      const learned = learnedBoxTop.get(boxKey(mode.kind, r.width))
      const ahead = learned === undefined ? 0 : learned - (r.top + window.scrollY)
      if (Math.abs(ahead) >= 0.5) {
        for (const el of [pocketRef.current, ...elements.current.values()]) if (el) shiftCard(el, { to: ahead })
      }
    }
  }, [mode, place, stackOrder, cards, heightMode.kind])

  // The stack tucks into the pocket once it has arrived (spread, as the cards land), and opens again whenever
  // it is left
  useEffect(() => {
    if (mode.kind !== 'stack') {
      setClosed(false)
      return
    }
    const t = window.setTimeout(() => setClosed(true), prefersReducedMotion() ? 0 : 550)
    return () => window.clearTimeout(t)
  }, [mode.kind])

  // Closed ⇄ open: the cards and the pocket move together; the box takes the new height and the page under it
  // slides with the cards from where each part was (slideBelowFrom; on a desktop the figures beside the wallet
  // stay in their row and only grow or shrink with it)
  const lastClosed = useRef(isClosed)
  useLayoutEffect(() => {
    if (lastClosed.current === isClosed) return
    lastClosed.current = isClosed
    if (mode.kind !== 'stack') return
    const box = boxRef.current
    if (box) slideBelowFrom(box)
    const to = isClosed ? closedPlace : place
    if (pocketRef.current) moveCard(pocketRef.current, isClosed ? closedPocket() : pocketPlace(mode), {})
    // Closing, the front card goes in first; opening, it comes out first and the others follow
    const order = [...stackOrder].reverse()
    order.forEach((id, k) => {
      const el = elements.current.get(id)
      const p = to.get(id)
      if (el && p) moveCard(el, p, { delay: STAGGER_MS * k })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClosed])

  // The wallet itself moved on the page (the new page's heading is taller or
  // shorter): carry the cards across so they don't jump, then let them settle
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    lastBoxHeight.current = box.offsetHeight
    recordBelow(box)
    const top = box.getBoundingClientRect().top + window.scrollY
    const prevTop = lastTop.current
    lastTop.current = top
    // The route has caught up: this is where the box sits in this mode
    if (heightMode.kind === mode.kind) learnedBoxTop.set(boxKey(mode.kind, box.getBoundingClientRect().width), top)
    if (prevTop === null || Math.abs(top - prevTop) < 0.5) return
    // Hold every card where it is on screen and let the carry ease out; their
    // own motion (if any) runs on untouched
    const by = top - prevTop
    for (const el of [pocketRef.current, ...elements.current.values()]) if (el) shiftCard(el, { by })
  })

  // Bake every glass card's stack and open places in idle time (cached, so only once)
  useEffect(() => {
    const t = window.setTimeout(() => {
      for (const c of cards) {
        const host = glassHost(c.id)
        if (!host) continue
        for (const m of [{ kind: 'stack' } as const, { kind: 'open', id: c.id } as const]) {
          const b = boxFor(m)
          const p = b && glassPlacement(m, c.id, b)
          if (p) prebakeGlass(host, c.id, p)
        }
      }
    }, 250)
    return () => window.clearTimeout(t)
    // glassHost / boxFor read refs; the places change with these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, heightMode.kind, stackOrder, cards])

  const shownTotal =
    mode.kind === 'open' && heroTotal?.accountId === mode.id && settledId === mode.id ? heroTotal : null

  return (
    <div className="wallet" data-mode={mode.kind} data-kind={kind} data-closed={isClosed || undefined} style={walletVars(stackOrder.length) as CSSProperties}>
      <div ref={boxRef} className="wallet__box">
        {cards.map(c => {
          const p = place.get(c.id)!
          const first = initial.get(c.id) ?? p
          const isOpen = mode.kind === 'open' && mode.id === c.id
          const total = isOpen && heroTotal?.accountId === c.id ? heroTotal : null
          const href = withQuery(isOpen ? BASE[kind] : c.path, period)
          return (
            <div
              key={c.id}
              ref={el => {
                if (el) elements.current.set(c.id, el)
                else elements.current.delete(c.id)
              }}
              className="wallet-card"
              style={{ transform: first.transform, opacity: first.opacity, zIndex: p.zIndex }}
              data-hidden={p.hidden ? '' : undefined}
              data-front={p.front ? '' : undefined}
              aria-hidden={p.hidden || undefined}
            >
              <Link
                href={href}
                scroll={false}
                tabIndex={p.hidden ? -1 : undefined}
                className="wallet-card__link"
                aria-label={
                  kind === 'banks'
                    ? isOpen ? 'כל החשבונות' : `חשבון ${c.name}`
                    : isOpen
                      ? 'כל הכרטיסים'
                      : `${cardLabel({ provider: c.provider, name: c.name, lastFour: c.lastFour, network: c.network })}${c.billingDay ? `, חיוב ב־${c.billingDay} לחודש` : ''}`
                }
                onClick={e => {
                  // Closed, a tap opens the wallet first (the strips show); the next tap on a strip opens the card
                  if (isClosed) {
                    e.preventDefault()
                    setClosed(false)
                    return
                  }
                  if (isPlainClick(e)) announceWalletRoute(href)
                }}
              >
                {kind === 'banks' ? (
                  // Card-shaped in the wallet (CSS); the band is the strip that shows in the stack.
                  // Open, it shows the balance its page published (nothing until then)
                  <BankElement
                    plain
                    hero
                    tilt={isOpen}
                    provider={c.provider}
                    name={c.name}
                    color={c.color}
                    colorChoice={c.colorChoice}
                    latest={isOpen ? total?.bank?.latest : undefined}
                    trend={isOpen ? (total?.bank?.trend ?? []) : []}
                    net={isOpen ? total?.bank?.net : undefined}
                    emptyText={isOpen && total ? 'אין תנועות בתקופה' : ''}
                  />
                ) : (
                <PaymentCard
                  decorative
                  tilt={isOpen}
                  glassBaked
                  glassId={c.id}
                  amount={isOpen ? (total ? { value: total.value, label: total.label } : null) : undefined}
                  amountVisible={isOpen && !!total && settledId === c.id}
                  provider={c.provider}
                  name={c.name}
                  lastFour={c.lastFour}
                  network={c.network}
                  color={c.color}
                  colorChoice={c.colorChoice}
                  billingDay={c.billingDay}
                />
                )}
              </Link>
            </div>
          )
        })}
        {overflow.length > 0 && (() => {
          const p = place.get(MORE_ID)!
          const first = initial.get(MORE_ID) ?? p
          const word = kind === 'banks' ? 'חשבונות' : 'כרטיסים'
          return (
            <div
              ref={el => {
                if (el) elements.current.set(MORE_ID, el)
                else elements.current.delete(MORE_ID)
              }}
              className="wallet-card"
              style={{ transform: first.transform, opacity: first.opacity, zIndex: p.zIndex }}
              data-hidden={p.hidden ? '' : undefined}
              aria-hidden={p.hidden || undefined}
            >
              <button
                type="button"
                tabIndex={p.hidden ? -1 : undefined}
                onClick={() => (isClosed ? setClosed(false) : setMoreOpen(true))}
                className="wallet-card__link wallet-more"
                aria-label={`עוד ${overflow.length} ${word}`}
              >
                <span className="wallet-more__strip">
                  <span className="wallet-more__count">+{overflow.length}</span>
                  <span>עוד {word}</span>
                </span>
              </button>
            </div>
          )
        })()}
        {stackOrder.length > 0 && (
          <div
            ref={pocketRef}
            className="wallet-pocket"
            style={{
              top: pocketTop(stackOrder.length),
              height: `${POCKET_HEIGHT_CQW}cqw`,
              transform: initialPocket.transform,
              opacity: initialPocket.opacity,
              zIndex: cards.length + 1,
              pointerEvents: mode.kind === 'stack' ? undefined : 'none',
            }}
            aria-hidden={mode.kind !== 'stack' || undefined}
            // The pocket opens and closes the wallet (ENG-178, ENG-179)
            onClick={() => {
              if (mode.kind === 'stack') setClosed(c => !c)
            }}
          >
            {/* The shadow and the notch's mask stay behind the text, not around it (globals.css) */}
            <div className="wallet-pocket__shape" aria-hidden>
              <div className="wallet-pocket__leather" />
            </div>
            <div className="wallet-pocket__content">
              <div className="wallet-pocket__body wallet-pocket__deboss">
                <p className="wallet-pocket__label">{kind === 'banks' ? 'יתרה בכל החשבונות' : 'סה״כ חיובים בכל הכרטיסים'}</p>
                {/* Hidden until the page gives the total; on the first visit it rolls up from 0, later from the last total */}
                <p className="wallet-pocket__total wallet-pocket__totalwrap" data-visible={stackTotal !== null ? '' : undefined}>
                  <span className="wallet-pocket__currency">₪</span>
                  <RollingNumber value={stackTotal ?? lastStackTotal} format="decimal" />
                </p>
              </div>
              <div className="wallet-pocket__foot wallet-pocket__deboss">
                <span className="wallet-pocket__chip">
                  {kind === 'banks'
                    ? active.length === 1 ? 'חשבון אחד' : `${active.length} חשבונות`
                    : active.length === 1 ? 'כרטיס אחד' : `${active.length} כרטיסים`}
                </span>
                {/* The bank pocket: the period's net in the mark's place (a bank account's face has it at its foot too) */}
                {kind === 'banks' && stackNet ? (
                  <span className="wallet-pocket__net">
                    {stackNet.label} <bdi data-money dir="ltr" className="wallet-pocket__netvalue">{formatNet(stackNet.value)}</bdi>
                  </span>
                ) : (
                  <span className="wallet-pocket__mark" aria-hidden>
                    תזרים
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {overflow.length > 0 && (
        <AppDialog open={moreOpen} onOpenChange={setMoreOpen} title={kind === 'banks' ? 'כל החשבונות' : 'כל הכרטיסים'}>
          <ul className="divide-y divide-border">
            {[...active].reverse().map(id => {
              const c = cards.find(x => x.id === id)!
              const href = withQuery(c.path, period)
              return (
                <li key={c.id}>
                  <Link
                    href={href}
                    scroll={false}
                    className="flex min-h-12 items-center gap-3 rounded-md px-1 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={e => {
                      setMoreOpen(false)
                      if (isPlainClick(e)) announceWalletRoute(href)
                    }}
                  >
                    <AccountMini
                      kind={kind === 'banks' ? 'BANK' : 'CREDIT_CARD'}
                      provider={c.provider}
                      color={c.color}
                      colorChoice={c.colorChoice}
                      network={c.network}
                      className="w-11 shrink-0"
                    />
                    <bdi className="min-w-0 truncate">{c.name}</bdi>
                  </Link>
                </li>
              )
            })}
          </ul>
        </AppDialog>
      )}
      {/* The open card's total for screen readers (its face is decorative). No caption
          under the wallet: the pages beside it carry the text, on cards and banks alike */}
      {shownTotal && kind === 'cards' && (
        <p className="sr-only">
          {shownTotal.label}: {shownTotal.value.toLocaleString('he-IL', { style: 'currency', currency: 'ILS' })}
        </p>
      )}
    </div>
  )
}
