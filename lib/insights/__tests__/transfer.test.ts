import { describe, expect, it } from 'vitest'
import { countsInTotals, transferLabel } from '../transfer'

describe('transferLabel', () => {
  it('without a managed target: to / from "my account"', () => {
    expect(transferLabel({ debit: 100, credit: 0 })).toBe('העברה לחשבון שלי')
    expect(transferLabel({ debit: 0, credit: 100 }, null)).toBe('העברה מחשבון שלי')
  })
  it('with a target: the arrow points the way the money went', () => {
    expect(transferLabel({ debit: 100, credit: 0 }, 'Fake bank')).toBe('העברה ← Fake bank')
    expect(transferLabel({ debit: 0, credit: 100 }, 'Fake bank')).toBe('העברה → Fake bank')
  })
})

describe('countsInTotals', () => {
  it('is false for a hidden row and for a transfer', () => {
    expect(countsInTotals({ ignored: false })).toBe(true)
    expect(countsInTotals({ ignored: true })).toBe(false)
    expect(countsInTotals({ ignored: false, transfer: true })).toBe(false)
  })
})
