import { describe, expect, it } from 'vitest'
import { STARTING_CATEGORIES } from '@/lib/db/starting-categories'
import {
  CATEGORY_PALETTE_SIZE,
  CATEGORY_SLOT_BY_NAME,
  categoryColorMap,
  categoryColorOf,
  categoryNameHash,
  categorySlot,
} from '../category-colors'

describe('category colours (ENG-167)', () => {
  it('gives every starting category its own listed slot', () => {
    for (const { name } of STARTING_CATEGORIES) expect(CATEGORY_SLOT_BY_NAME[name]).toBeDefined()
  })

  it('keeps expense categories apart: at most one repeat among them', () => {
    const slots = STARTING_CATEGORIES.filter(c => c.kind === 'EXPENSE').map(c => categorySlot(c.name))
    expect(slots.length - new Set(slots).size).toBeLessThanOrEqual(1)
  })

  it('never depends on rank or order', () => {
    const a = categoryColorMap(['מזון וצריכה', 'אופנה', 'שלי'])
    const b = categoryColorMap(['שלי', 'אופנה', 'מזון וצריכה'])
    expect(a).toEqual(b)
  })

  it('gives any other name a stable slot in range, trimmed', () => {
    for (const name of ['חתול', 'Netflix', 'מתנות לחגים', 'x']) {
      const slot = categorySlot(name)
      expect(slot).toBeGreaterThanOrEqual(1)
      expect(slot).toBeLessThanOrEqual(CATEGORY_PALETTE_SIZE)
      expect(categorySlot(` ${name} `)).toBe(slot)
    }
    expect(categoryColorOf('חתול')).toBe(`var(--category-${categorySlot('חתול')})`)
  })

  it('hashes with FNV-1a over UTF-16 code units (the iPhone app pins the same values)', () => {
    expect(categoryNameHash('')).toBe(0x811c9dc5)
    expect(categoryNameHash('a')).toBe(0xe40c292c)
    expect(categoryNameHash('חתול')).toBe(2946230525)
    expect(categoryNameHash('Netflix')).toBe(435247115)
    expect(categorySlot('חתול')).toBe(6)
    expect(categorySlot('Netflix')).toBe(16)
    expect(categorySlot('מתנות לחגים')).toBe(8)
  })
})
