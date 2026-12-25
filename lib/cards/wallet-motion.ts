/*
 * Geometry and motion of the card wallet (ENG-56; components/cards/card-wallet.tsx).
 * Pure functions, so they are unit-tested.
 */

/** Card height as a share of its width: 54 / 85.6 mm. */
export const CARD_HEIGHT_CQW = 63.0841
/** A stack strip: the visible top of a card behind another (nickname + issuer, an easy tap target). */
export const STRIP = 'max(50px, 13.7cqw)'
/**
 * The leather pocket (round 7) spans the wallet's full width, like the other
 * UI cards; the credit cards stand inside it, 7% smaller (about 12-14px in on
 * each side: 334px cards in a 358px pocket on a phone, 352 in 380 on a
 * desktop), each showing only its strip. The front card shows this much above
 * the pocket (a 44px tap target); the pocket is 61% of the wallet's width tall
 * (222px / 230px). On a card's page the open card is full width, so opening
 * and closing is one translate + scale (a FLIP of the same element).
 */
export const STACK_SCALE = 0.93
export const FRONT_PEEK = 'max(44px, 12cqw)'
export const POCKET_HEIGHT_CQW = 61
/** Gap below the open card before the hidden cards' resting place. */
const HIDDEN_GAP_PX = 24
const HIDDEN_STEP_PX = 14

/** The stack shows at most this many cards; the rest sit behind a "+N" tab at the back */
export const MAX_STACKED = 3
/** The "+N" tab's id in a stack order (it takes a card's place, at the back) */
export const MORE_ID = '__more'

/**
 * The stack's order (back to front) for these active cards (back to front): all of them, or,
 * past MAX_STACKED, the "+N" tab at the back, then the front MAX_STACKED cards. `overflow` is
 * the cards behind the tab, in their own order.
 */
export function stackLayout(activeBackToFront: string[]): { order: string[]; overflow: string[] } {
  if (activeBackToFront.length <= MAX_STACKED) return { order: activeBackToFront, overflow: [] }
  const cut = activeBackToFront.length - MAX_STACKED
  return { order: [MORE_ID, ...activeBackToFront.slice(cut)], overflow: activeBackToFront.slice(0, cut) }
}

export type WalletMode = { kind: 'stack' } | { kind: 'open'; id: string } | { kind: 'none' }

export interface WalletCardInfo {
  id: string
  archived: boolean
}

/**
 * Which state a path puts the wallet in: the stack on the overview (`base`,
 * /cards or /banks), one card open on <base>/<id>.
 */
export function walletModeFor(path: string, cards: WalletCardInfo[], base = '/cards'): WalletMode {
  const clean = path.split(/[?#]/)[0].replace(/\/$/, '') || '/'
  if (clean === base) return cards.some(c => !c.archived) ? { kind: 'stack' } : { kind: 'none' }
  if (!clean.startsWith(`${base}/`)) return { kind: 'none' }
  const m = clean.slice(base.length).match(/^\/([^/]+)$/)
  if (!m) return { kind: 'none' }
  let id = m[1]
  try {
    id = decodeURIComponent(id)
  } catch {
    // keep the raw segment
  }
  return cards.some(c => c.id === id) ? { kind: 'open', id } : { kind: 'none' }
}

export interface CardPlacement {
  transform: string
  opacity: number
  /** Out of the way (open mode's other cards, archived cards in the stack) */
  hidden: boolean
  zIndex: number
  /** The card in front of the stack */
  front: boolean
}

/**
 * Where every card sits in a mode. `stackOrder` is back to front (the front
 * card last, so document order is paint order). CSS lengths in container
 * units of the wallet, so the server render is right at any width.
 */
export function placements(mode: WalletMode, cards: WalletCardInfo[], stackOrder: string[]): Map<string, CardPlacement> {
  const out = new Map<string, CardPlacement>()
  const hidden = (k: number, z: number): CardPlacement => ({
    transform: `translate3d(0, calc(${CARD_HEIGHT_CQW}cqw + ${HIDDEN_GAP_PX + k * HIDDEN_STEP_PX}px), 0) scale(0.97)`,
    opacity: 0,
    hidden: true,
    zIndex: z,
    front: false,
  })
  if (mode.kind === 'open') {
    // The open card on top; the others below it, out of sight, nearest first
    let k = 0
    const others = [...stackOrder].reverse()
    for (const c of cards) if (!others.includes(c.id)) others.push(c.id)
    for (const id of others) {
      if (id === mode.id) continue
      out.set(id, hidden(k++, stackOrder.indexOf(id) + 1))
    }
    // Above the pocket (which sits at cards.length + 1) while it rises out of it;
    // at OPEN_Y: the top of the box on a phone, centred in it on a desktop
    out.set(mode.id, {
      transform: `translate3d(0, ${OPEN_Y}, 0)`,
      opacity: 1,
      hidden: false,
      zIndex: cards.length + 2,
      front: true,
    })
    return out
  }
  stackOrder.forEach((id, i) => {
    out.set(id, {
      transform: `${i === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, calc(${i} * ${STRIP}), 0)`} scale(${STACK_SCALE})`,
      opacity: 1,
      hidden: false,
      zIndex: i + 1,
      front: i === stackOrder.length - 1,
    })
  })
  cards.forEach((c, k) => {
    if (!out.has(c.id)) out.set(c.id, hidden(k, 0))
  })
  return out
}

function pocketTopExpr(stackCount: number): string {
  return stackCount <= 1 ? FRONT_PEEK : `${stackCount - 1} * ${STRIP} + ${FRONT_PEEK}`
}

/**
 * Where the open card sits, as a CSS length set per screen (app/globals.css):
 * - phones (below lg, OPEN_AT_TOP_QUERY): at the top of the box, which shrinks
 *   to the card (`.wallet[data-mode='open'] .wallet__box`), and the page under
 *   the wallet slides up with it (components/cards/card-wallet.tsx), so an open
 *   card has no empty band above and below it;
 * - desktop: openOffset, centred in a box that keeps the stack's height, so the
 *   figures beside the wallet never move.
 * The wallet sets `--wallet-open-y-lg` and `--wallet-box-h` (walletVars).
 */
export const OPEN_Y = 'var(--wallet-open-y)'
/** Screens where the open card goes to the top and the box shrinks to it (below Tailwind's lg) */
export const OPEN_AT_TOP_QUERY = '(max-width: 1023.98px)'

/** The wallet's CSS variables for this many cards in the stack (see OPEN_Y). */
export function walletVars(stackCount: number): Record<'--wallet-box-h' | '--wallet-open-y-lg', string> {
  return { '--wallet-box-h': boxHeight({ kind: 'stack' }, stackCount), '--wallet-open-y-lg': openOffset(stackCount) }
}

/**
 * How far down the open card sits on a desktop (CSS): centred in the box, which
 * stays the stack's height (boxHeight), so the space it leaves is split above
 * and below it. Without a stack the box is one card tall: no offset.
 */
export function openOffset(stackCount: number): string {
  if (stackCount < 1) return '0px'
  return `calc((${pocketTopExpr(stackCount)} + ${POCKET_HEIGHT_CQW}cqw - ${CARD_HEIGHT_CQW}cqw) / 2)`
}

/** Where the open card sits in px for a wallet this wide (FRONT_PEEK: max(44px, 12cqw)); 0 at the top (phones). */
export function openOffsetPx(walletWidth: number, stackCount: number, atTop = false): number {
  if (stackCount < 1 || atTop) return 0
  const w = walletWidth
  const pocketTop = (stackCount - 1) * stripPx(w) + Math.max(44, w * 0.12)
  return (pocketTop + (w * POCKET_HEIGHT_CQW) / 100 - (w * CARD_HEIGHT_CQW) / 100) / 2
}

/** Where the pocket's top sits in the stack (CSS): just under the front card's strip. */
export function pocketTop(stackCount: number): string {
  return `calc(${pocketTopExpr(stackCount)})`
}

/**
 * Height of the wallet box (CSS): the cards down to the pocket's bottom. On a
 * desktop in BOTH modes, so the figures beside the wallet never move when a
 * card opens or closes; on a phone an open card's box is the card's height
 * (CSS, see OPEN_Y). The stack is always the taller (its front peek plus the
 * pocket exceed one card). Without a stack (only archived cards): one card.
 */
export function boxHeight(_mode: WalletMode, stackCount: number): string {
  if (stackCount < 1) return `${CARD_HEIGHT_CQW}cqw`
  return `calc(${pocketTopExpr(stackCount)} + ${POCKET_HEIGHT_CQW}cqw)`
}

/**
 * The response (s) for which a spring with this damping ratio settles (within
 * 0.1%, as springEasing samples it) in `durationMs`: the settle time is
 * ln(1000 / sqrt(1 - z²)) / (z·ω) with ω = 2π / response.
 */
export function springResponseFor(durationMs: number, dampingRatio = 0.92): number {
  const z = Math.min(dampingRatio, 0.999)
  return (2 * Math.PI * z * (durationMs / 1000)) / Math.log(1000 / Math.sqrt(1 - z * z))
}

/** A spring's position over time (0 → 1) and when it settles within 0.1%, in s. */
function springCurve(dampingRatio: number, response: number): { at: (t: number) => number; end: number } {
  const omega = (2 * Math.PI) / response
  const z = dampingRatio
  const at = (t: number) => {
    if (z >= 1) return 1 - Math.exp(-omega * t) * (1 + omega * t)
    const wd = omega * Math.sqrt(1 - z * z)
    return 1 - Math.exp(-z * omega * t) * (Math.cos(wd * t) + ((z * omega) / wd) * Math.sin(wd * t))
  }
  const step = 1 / 120
  let end = step
  // Settled once the envelope is within 0.1%
  while (Math.exp(-z * omega * end) * (z >= 1 ? 1 + omega * end : 1 / Math.sqrt(1 - z * z)) > 0.001 && end < 2) end += step
  return { at, end }
}

/**
 * A spring as a CSS linear() easing.
 * Apple's parameters: damping ratio (1 = no overshoot) and response (s).
 * Sampled until it settles within 0.1% of the target.
 */
export function springEasing(dampingRatio = 0.92, response = 0.42): { easing: string; duration: number } {
  const { at, end } = springCurve(dampingRatio, response)
  const step = 1 / 120
  const n = Math.max(12, Math.round(end / step))
  const points: string[] = []
  for (let i = 0; i <= n; i++) {
    const v = i === n ? 1 : at((i / n) * end)
    points.push(String(Math.round(v * 10000) / 10000))
  }
  return { easing: `linear(${points.join(', ')})`, duration: Math.round(end * 1000) }
}

/**
 * The same spring as `segments` + 1 progress values, evenly spaced in time,
 * for keyframes joined by plain linear steps. Safari (Core Animation) runs a
 * linear() easing on the main thread, where the new page's render stalls it;
 * keyframes like these it runs on the compositor.
 */
export function springSamples(dampingRatio = 0.92, response = 0.42, segments = 24): { progress: number[]; duration: number } {
  const { at, end } = springCurve(dampingRatio, response)
  const progress: number[] = []
  for (let i = 0; i <= segments; i++) progress.push(i === segments ? 1 : i === 0 ? 0 : at((i / segments) * end))
  return { progress, duration: Math.round(end * 1000) }
}

/** A stack strip in px for a wallet this wide (STRIP: max(50px, 13.7cqw)). */
export function stripPx(walletWidth: number): number {
  return Math.max(50, walletWidth * 0.137)
}

/**
 * Where a card will sit on the document in a mode, for baking its glass
 * ahead (ENG-72): the wallet box's top-left on the document and its width,
 * and the card's place in the stack (back to front). The card is as wide as
 * the box; in the stack it is scaled by STACK_SCALE from its top centre.
 * Null for a card that is hidden in that mode.
 */
export function predictCardPlacement(
  mode: WalletMode,
  cardId: string,
  stackOrder: string[],
  box: { x: number; y: number; width: number },
  /** The open card at the top of the box (phones, OPEN_AT_TOP_QUERY) */
  openAtTop = false
): { rect: { x: number; y: number; width: number; height: number }; scaleX: number; scaleY: number } | null {
  const w = box.width
  const h = (w * CARD_HEIGHT_CQW) / 100
  if (mode.kind === 'open') {
    if (mode.id !== cardId) return null
    return { rect: { x: box.x, y: box.y + openOffsetPx(w, stackOrder.length, openAtTop), width: w, height: h }, scaleX: 1, scaleY: 1 }
  }
  if (mode.kind !== 'stack') return null
  const i = stackOrder.indexOf(cardId)
  if (i < 0) return null
  const s = STACK_SCALE
  return {
    rect: { x: box.x + (w * (1 - s)) / 2, y: box.y + i * stripPx(w), width: w * s, height: h * s },
    scaleX: s,
    scaleY: s,
  }
}

/**
 * The vertical part of a computed CSS `translate` ('none', '12px', '0px 40px'
 * or '0px 40px 0px'), in px. The wallet carries its cards across a move of
 * the wallet box on the page with `translate` (components/cards/card-wallet.tsx).
 */
export function translateYOf(computed: string | null | undefined): number {
  if (!computed || computed === 'none') return 0
  const parts = computed.trim().split(/\s+/)
  const y = parts.length > 1 ? parseFloat(parts[1]) : 0
  return Number.isFinite(y) ? y : 0
}

/**
 * The wallet at rest on a phone (ENG-178, the iPhone app's design A2, WalletStack): closed, one card tall. The
 * pocket's top sits a small lip under the box's top and every card stands inside it, its bottom on the pocket's
 * bottom, so only the front card's face shows through the thumb notch. A tap opens it to the stack (each card's
 * strip above the pocket); a tap on a strip opens that card.
 */
export const CLOSED_POCKET_TOP_CQW = CARD_HEIGHT_CQW - POCKET_HEIGHT_CQW
/** A tucked card's top: its bottom on the pocket's bottom */
export const CLOSED_CARD_TOP_CQW = CLOSED_POCKET_TOP_CQW + POCKET_HEIGHT_CQW - CARD_HEIGHT_CQW * STACK_SCALE
/** The closed wallet's box: one card tall */
export const CLOSED_BOX_H = `${CARD_HEIGHT_CQW}cqw`

/** Every stack card's place in the closed wallet (the others keep `open`'s places) */
export function closedPlacements(open: Map<string, CardPlacement>, stackOrder: string[]): Map<string, CardPlacement> {
  const out = new Map(open)
  stackOrder.forEach(id => {
    const p = open.get(id)
    if (!p) return
    out.set(id, { ...p, transform: `translate3d(0, ${CLOSED_CARD_TOP_CQW}cqw, 0) scale(${STACK_SCALE})` })
  })
  return out
}

/** How far the pocket moves up from its stack place to close: its top a lip under the box's top */
export function closedPocketTransform(stackCount: number): string {
  return `translate3d(0, calc(${CLOSED_POCKET_TOP_CQW}cqw - (${pocketTopExpr(stackCount)})), 0)`
}
