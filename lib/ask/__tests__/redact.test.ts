import { describe, expect, it } from 'vitest'
import { accountLabel, maskCardDigits, maskLongNumbers } from '../redact'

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

describe('maskLongNumbers: card numbers in space-separated groups', () => {
  it('masks groups of 3+ digits that total 12 or more', () => {
    expect(maskLongNumbers('חיוב 4580 1234 5678 9012 בחנות')).toBe('חיוב •••• בחנות')
    expect(maskLongNumbers('4580 123 4567 8901')).toBe('••••')
    expect(maskLongNumbers('CARD 123 456 789 012')).toBe('CARD ••••')
  })
  it('leaves dates, short groups and a last four alone', () => {
    for (const t of ['12 34 56', '15 01 2030', 'SHOP 1234 5678', 'שולם 123 456 789', 'תשלום 4580 לחנות']) expect(maskLongNumbers(t)).toBe(t)
  })
})

describe('maskCardDigits and dates', () => {
  it('leaves a year that equals a last four inside a date', () => {
    expect(maskCardDigits('15/03/2026', ['2026'])).toBe('15/03/2026')
    expect(maskCardDigits('2026-01-15', ['2026'])).toBe('2026-01-15')
    expect(maskCardDigits('15.03.2026', ['2026'])).toBe('15.03.2026')
    expect(maskCardDigits('כאל 2026', ['2026'])).toBe('כאל')
  })
  it('long numbers are masked before the last four, so no part of an account number is left', () => {
    const tidy = (t: string) => maskCardDigits(maskLongNumbers(t), ['1234'])
    expect(tidy('12-345-1234')).toBe('••••')
    expect(tidy('SHOPCO 1234')).toBe('SHOPCO')
  })
})

describe('maskCardDigits', () => {
  it('removes a known last four that stands alone, in any position', () => {
    expect(maskCardDigits('SHOPCO 4321', ['4321'])).toBe('SHOPCO')
    expect(maskCardDigits('4321 SHOPCO', ['4321'])).toBe('SHOPCO')
    expect(maskCardDigits('SHOPCO *4321 TLV', ['4321'])).toBe('SHOPCO TLV')
    expect(maskCardDigits('SHOPCO 4321 1111', ['4321', '1111'])).toBe('SHOPCO')
  })
  it('leaves longer numbers, other numbers and text alone', () => {
    expect(maskCardDigits('SHOP 43210', ['4321'])).toBe('SHOP 43210')
    expect(maskCardDigits('SHOP 9999', ['4321'])).toBe('SHOP 9999')
    expect(maskCardDigits('ref-4321x', ['4321'])).toBe('ref-4321x')
    expect(maskCardDigits('SHOPCO 4321', [])).toBe('SHOPCO 4321')
  })
})
