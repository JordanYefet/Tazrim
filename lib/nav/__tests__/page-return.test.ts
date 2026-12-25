import { describe, expect, it } from 'vitest'
import { pageSection } from '../page-return'

describe('pageSection (ENG-173)', () => {
  it('names a section by its first segment', () => {
    expect(pageSection('/')).toBe('/')
    expect(pageSection('/banks')).toBe('banks')
    expect(pageSection('/banks/acct_test_bank')).toBe('banks')
    expect(pageSection('/cards/acct_test_card')).toBe('cards')
  })

  it('counts the three insights pages as one section', () => {
    expect(pageSection('/recurring')).toBe('insights')
    expect(pageSection('/projection')).toBe('insights')
    expect(pageSection('/analysis/bank')).toBe('insights')
  })
})
