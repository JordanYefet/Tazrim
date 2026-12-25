import { describe, expect, it } from 'vitest'
import { categoryTiles } from '../category-tiles'

describe('categoryTiles (ENG-171)', () => {
  const spent = { 'מזון וצריכה': { 1: 1200, 2: 1200 }, 'אופנה': { 1: 600 }, 'תשלום כרטיס אשראי': { 1: 5000 }, 'ריק': { 1: 0 } }

  it('averages over the months so far in the current year, largest first, without the card payments', () => {
    const tiles = categoryTiles(spent, 2026, new Date(2026, 1, 15))
    expect(tiles).toEqual([
      { name: 'מזון וצריכה', monthlyAverage: 1200 },
      { name: 'אופנה', monthlyAverage: 300 },
    ])
  })

  it('averages a past year over 12 months', () => {
    expect(categoryTiles(spent, 2025, new Date(2026, 1, 15))[0]).toEqual({ name: 'מזון וצריכה', monthlyAverage: 200 })
  })
})
