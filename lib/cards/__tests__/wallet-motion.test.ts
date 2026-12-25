import { describe, expect, it } from 'vitest'
import {
  CARD_HEIGHT_CQW,
  CLOSED_CARD_TOP_CQW,
  CLOSED_POCKET_TOP_CQW,
  POCKET_HEIGHT_CQW,
  closedPlacements,
  closedPocketTransform,
  MORE_ID,
  STACK_SCALE,
  OPEN_Y,
  boxHeight,
  openOffset,
  openOffsetPx,
  placements,
  pocketTop,
  predictCardPlacement,
  springEasing,
  springSamples,
  springResponseFor,
  stackLayout,
  stripPx,
  translateYOf,
  walletModeFor,
  walletVars,
} from '../wallet-motion'
import { MOTION } from '@/lib/motion'

// Made-up account ids
const cards = [
  { id: 'card_a', archived: false },
  { id: 'card_b', archived: false },
  { id: 'card_old', archived: true },
]
const stackOrder = ['card_b', 'card_a'] // back to front

describe('walletModeFor', () => {
  it('works on another base (the bank wallet on /banks)', () => {
    expect(walletModeFor('/banks', cards, '/banks')).toEqual({ kind: 'stack' })
    expect(walletModeFor(`/banks/${cards[0].id}?year=2030`, cards, '/banks')).toEqual({ kind: 'open', id: cards[0].id })
    expect(walletModeFor('/banks/categories', cards, '/banks')).toEqual({ kind: 'none' })
    expect(walletModeFor(`/banks/${cards[0].id}/categories`, cards, '/banks')).toEqual({ kind: 'none' })
    expect(walletModeFor('/cards', cards, '/banks')).toEqual({ kind: 'none' })
    expect(walletModeFor('/banksx', cards, '/banks')).toEqual({ kind: 'none' })
  })

  it('is the stack on /cards and one open card on /cards/<id>', () => {
    expect(walletModeFor('/cards', cards)).toEqual({ kind: 'stack' })
    expect(walletModeFor('/cards?year=2030', cards)).toEqual({ kind: 'stack' })
    expect(walletModeFor('/cards/card_a', cards)).toEqual({ kind: 'open', id: 'card_a' })
    expect(walletModeFor('/cards/card_old/', cards)).toEqual({ kind: 'open', id: 'card_old' })
  })

  it('is off for other pages, unknown cards and an empty wallet', () => {
    expect(walletModeFor('/cards/categories', cards)).toEqual({ kind: 'none' })
    expect(walletModeFor('/cards/card_a/categories', cards)).toEqual({ kind: 'none' })
    expect(walletModeFor('/cards/nope', cards)).toEqual({ kind: 'none' })
    expect(walletModeFor('/banks', cards)).toEqual({ kind: 'none' })
    expect(walletModeFor('/cards', [{ id: 'x', archived: true }])).toEqual({ kind: 'none' })
  })
})

describe('placements', () => {
  it('stacks back to front with the front card last', () => {
    const p = placements({ kind: 'stack' }, cards, stackOrder)
    expect(p.get('card_b')).toMatchObject({ transform: 'translate3d(0, 0, 0) scale(0.93)', zIndex: 1, front: false, hidden: false })
    expect(p.get('card_a')).toMatchObject({ zIndex: 2, front: true, opacity: 1 })
    expect(p.get('card_a')!.transform).toBe('translate3d(0, calc(1 * max(50px, 13.7cqw)), 0) scale(0.93)')
    expect(p.get('card_old')).toMatchObject({ hidden: true, opacity: 0 })
  })

  it('puts the open card on top, at OPEN_Y (set per screen), and the others out of sight below it', () => {
    const p = placements({ kind: 'open', id: 'card_b' }, cards, stackOrder)
    expect(p.get('card_b')).toMatchObject({ opacity: 1, zIndex: 5, front: true })
    expect(p.get('card_b')!.transform).toBe('translate3d(0, var(--wallet-open-y), 0)')
    expect(OPEN_Y).toBe('var(--wallet-open-y)')
    expect(p.get('card_a')).toMatchObject({ hidden: true, opacity: 0 })
    expect(p.get('card_old')).toMatchObject({ hidden: true })
  })
})

describe('walletVars', () => {
  it('gives the stack-tall box and the desktop (centred) open offset', () => {
    expect(walletVars(3)).toEqual({ '--wallet-box-h': boxHeight({ kind: 'stack' }, 3), '--wallet-open-y-lg': openOffset(3) })
    expect(walletVars(0)).toEqual({ '--wallet-box-h': '63.0841cqw', '--wallet-open-y-lg': '0px' })
  })
})

describe('boxHeight and pocketTop', () => {
  it('is the strips plus the pocket, open or stacked, so the page around the wallet never moves', () => {
    expect(boxHeight({ kind: 'stack' }, 3)).toBe('calc(2 * max(50px, 13.7cqw) + max(44px, 12cqw) + 61cqw)')
    expect(boxHeight({ kind: 'open', id: 'card_a' }, 3)).toBe(boxHeight({ kind: 'stack' }, 3))
    // Only archived cards: no stack, one card's height
    expect(boxHeight({ kind: 'open', id: 'card_a' }, 0)).toBe('63.0841cqw')
    expect(pocketTop(3)).toBe('calc(2 * max(50px, 13.7cqw) + max(44px, 12cqw))')
  })

  it('shows the top of a single card above the pocket', () => {
    expect(pocketTop(1)).toBe('calc(max(44px, 12cqw))')
    expect(boxHeight({ kind: 'stack' }, 1)).toBe('calc(max(44px, 12cqw) + 61cqw)')
  })
})

describe('springEasing', () => {
  it('runs from 0 to 1 and settles in about half a second', () => {
    const { easing, duration } = springEasing(0.92, 0.42)
    const values = easing.slice('linear('.length, -1).split(', ').map(Number)
    expect(values[0]).toBe(0)
    expect(values[values.length - 1]).toBe(1)
    expect(duration).toBeGreaterThan(350)
    expect(duration).toBeLessThan(700)
    // barely underdamped: any overshoot stays tiny
    expect(Math.max(...values)).toBeLessThan(1.01)
  })

  it('does not overshoot when critically damped', () => {
    const values = springEasing(1, 0.4).easing.slice(7, -1).split(', ').map(Number)
    expect(Math.max(...values)).toBeLessThanOrEqual(1)
  })
})

describe('the wallet spring and the page beat (ENG-67)', () => {
  it('settles within 25ms of MOTION.page, so the card lands with the page content', () => {
    // Same parameters as components/cards/card-wallet.tsx
    expect(Math.abs(springEasing(0.92, springResponseFor(MOTION.page, 0.92)).duration - MOTION.page)).toBeLessThanOrEqual(25)
  })

  it('derives the response from any duration', () => {
    for (const ms of [300, 480, 600, 800]) {
      expect(Math.abs(springEasing(0.92, springResponseFor(ms, 0.92)).duration - ms)).toBeLessThanOrEqual(10)
    }
  })
})

describe('predictCardPlacement (ENG-72: baking glass ahead)', () => {
  const box = { x: 16, y: 400, width: 358 }
  const order = ['back', 'middle', 'front']
  it('the open card is full width, centred top to bottom in the box', () => {
    const p = predictCardPlacement({ kind: 'open', id: 'front' }, 'front', order, box)!
    expect(p.rect).toEqual({ x: 16, y: 400 + openOffsetPx(358, 3), width: 358, height: (358 * CARD_HEIGHT_CQW) / 100 })
    expect(p.scaleX).toBe(1)
  })

  it('on a phone the open card is at the top of the box', () => {
    const p = predictCardPlacement({ kind: 'open', id: 'front' }, 'front', order, box, true)!
    expect(p.rect.y).toBe(400)
    expect(openOffsetPx(358, 3, true)).toBe(0)
  })

  it('centres the open card: equal space above and below it in the stack-tall box', () => {
    // One card, 358 wide: the box is max(44, 43) + 61% = 262.4px tall, the card 225.8px
    const w = 358
    const box = Math.max(44, w * 0.12) + w * 0.61
    const card = (w * CARD_HEIGHT_CQW) / 100
    expect(openOffsetPx(w, 1)).toBeCloseTo((box - card) / 2)
    expect(openOffsetPx(w, 0)).toBe(0)
    expect(openOffset(0)).toBe('0px')
    expect(openOffset(2)).toBe('calc((1 * max(50px, 13.7cqw) + max(44px, 12cqw) + 61cqw - 63.0841cqw) / 2)')
  })
  it('other cards are hidden while one is open', () => {
    expect(predictCardPlacement({ kind: 'open', id: 'front' }, 'back', order, box)).toBeNull()
  })
  it('stack cards are scaled from their top centre and stepped down by a strip', () => {
    const back = predictCardPlacement({ kind: 'stack' }, 'back', order, box)!
    const front = predictCardPlacement({ kind: 'stack' }, 'front', order, box)!
    expect(back.rect.y).toBe(400)
    expect(front.rect.y).toBeCloseTo(400 + 2 * stripPx(358))
    expect(back.rect.width).toBeCloseTo(358 * STACK_SCALE)
    expect(back.rect.x).toBeCloseTo(16 + (358 * (1 - STACK_SCALE)) / 2)
    expect(front.scaleX).toBe(STACK_SCALE)
  })
  it('the strip is at least 50px, else 13.7% of the wallet', () => {
    expect(stripPx(300)).toBe(50)
    expect(stripPx(1000)).toBeCloseTo(137)
  })
  it('a card not in the stack has no stack place', () => {
    expect(predictCardPlacement({ kind: 'stack' }, 'archived', order, box)).toBeNull()
    expect(predictCardPlacement({ kind: 'none' }, 'front', order, box)).toBeNull()
  })
})

describe('translateYOf (carrying the cards across a move of the wallet box)', () => {
  it('reads the vertical part of a computed translate', () => {
    expect(translateYOf('none')).toBe(0)
    expect(translateYOf('')).toBe(0)
    expect(translateYOf(undefined)).toBe(0)
    // One value is x only
    expect(translateYOf('12px')).toBe(0)
    expect(translateYOf('0px 40px')).toBe(40)
    expect(translateYOf('0px -12.5px')).toBe(-12.5)
    expect(translateYOf('3px -7px 0px')).toBe(-7)
  })
})

describe('stackLayout', () => {
  it('stacks every card up to three', () => {
    expect(stackLayout(['c', 'b', 'a'])).toEqual({ order: ['c', 'b', 'a'], overflow: [] })
  })

  it('past three: the "+N" tab at the back, then the three front cards', () => {
    expect(stackLayout(['e', 'd', 'c', 'b', 'a'])).toEqual({ order: [MORE_ID, 'c', 'b', 'a'], overflow: ['e', 'd'] })
  })

  it('places the tab like a card at the back, and hides the cards behind it', () => {
    const cards = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, archived: false }))
    const { order } = stackLayout(['e', 'd', 'c', 'b', 'a'])
    const p = placements({ kind: 'stack' }, cards, order)
    expect(p.get(MORE_ID)).toMatchObject({ hidden: false, zIndex: 1 })
    expect(p.get('a')).toMatchObject({ hidden: false, front: true })
    expect(p.get('d')!.hidden).toBe(true)
    expect(p.get('e')!.hidden).toBe(true)
  })

  it('opens a card from behind the tab like any other', () => {
    const cards = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, archived: false }))
    const { order } = stackLayout(['e', 'd', 'c', 'b', 'a'])
    const p = placements({ kind: 'open', id: 'e' }, cards, order)
    expect(p.get('e')).toMatchObject({ hidden: false, front: true })
    expect(p.get(MORE_ID)!.hidden).toBe(true)
  })
})

describe('springSamples (keyframes Safari can run on the compositor)', () => {
  it('samples the same curve as springEasing, evenly in time, from 0 to exactly 1', () => {
    const { progress, duration } = springSamples(0.92, 0.42, 24)
    expect(progress).toHaveLength(25)
    expect(progress[0]).toBe(0)
    expect(progress[24]).toBe(1)
    expect(duration).toBe(springEasing(0.92, 0.42).duration)
    // Mostly done early (a strong ease-out), and never going backwards past the target by more than a hair
    expect(progress[6]).toBeGreaterThan(0.5)
    for (const p of progress) expect(p).toBeLessThanOrEqual(1.002)
  })

  it('lands on the page beat like the easing', () => {
    expect(Math.abs(springSamples(0.92, springResponseFor(MOTION.page, 0.92)).duration - MOTION.page)).toBeLessThanOrEqual(25)
  })
})

describe('the closed wallet (ENG-178)', () => {
  it('stands every card inside the pocket, its bottom on the pocket bottom, in a box one card tall', () => {
    expect(CLOSED_CARD_TOP_CQW + CARD_HEIGHT_CQW * STACK_SCALE).toBeCloseTo(CLOSED_POCKET_TOP_CQW + POCKET_HEIGHT_CQW, 6)
    expect(CLOSED_POCKET_TOP_CQW + POCKET_HEIGHT_CQW).toBeCloseTo(CARD_HEIGHT_CQW, 6)
    const open = placements({ kind: 'stack' }, [{ id: 'a', archived: false }, { id: 'b', archived: false }], ['a', 'b'])
    const closed = closedPlacements(open, ['a', 'b'])
    expect(closed.get('a')!.transform).toBe(closed.get('b')!.transform)
    expect(closed.get('b')!.front).toBe(true)
    expect(closedPocketTransform(2)).toContain(`${CLOSED_POCKET_TOP_CQW}cqw`)
  })
})
