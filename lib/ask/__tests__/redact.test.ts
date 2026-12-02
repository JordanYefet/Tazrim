import { describe, expect, it } from 'vitest'
import { accountLabel, maskLongNumbers } from '../redact'

describe('accountLabel', () => {
  it('removes the card last four', () => {
    expect(accountLabel({ displayName: 'MAX 4321', cardLastFour: '4321', kind: 'CREDIT_CARD' })).not.toContain('4321')
    expect(accountLabel({ displayName: 'Visa 1234 משפחה', cardLastFour: '1234', kind: 'CREDIT_CARD' })).toBe('Visa משפחה')
  })
  it('removes digit runs of 4+ even without cardLastFour', () => {
    expect(accountLabel({ displayName: 'לאומי 12-345678', kind: 'BANK' })).not.toMatch(/\d{4}/)
    expect(accountLabel({ displayName: 'MAX 9876', kind: 'CREDIT_CARD' })).toBe('MAX')
  })
  it('falls back to a generic name', () => {
    expect(accountLabel({ displayName: '1234', kind: 'BANK' })).toBe('חשבון בנק')
    expect(accountLabel({ displayName: '1234', cardLastFour: '1234', kind: 'CREDIT_CARD' })).toBe('כרטיס אשראי')
  })
})

describe('maskLongNumbers', () => {
  it('masks long account-like numbers', () => {
    const out = maskLongNumbers('העברה לחשבון 12-345-678901 ממני')
    expect(out).not.toMatch(/\d{6}/)
    expect(out).toContain('••••')
    expect(maskLongNumbers('ref 1234567')).toBe('ref ••••')
  })
  it('keeps short numbers and amounts', () => {
    expect(maskLongNumbers('SHOPCO 24/7')).toBe('SHOPCO 24/7')
    expect(maskLongNumbers('149.90')).toBe('149.90')
  })
  it('keeps dates and spaced digit groups', () => {
    for (const t of ['תשלום 2030-01-15 לחנות', '15-01-2030', '5-1-2030', '15-01-30', 'ביום 15 01 2030 שולם', '12 34 56 חיוב']) {
      expect(maskLongNumbers(t)).toBe(t)
    }
    expect(maskLongNumbers('חשבון 123456789')).toBe('חשבון ••••')
  })
})
