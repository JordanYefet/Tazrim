import { describe, expect, it } from 'vitest'
import { INSIGHTS_DEFAULT, INSIGHTS_PAGES, insightsPageOf, isInsightsActive } from '../insights'

describe('insights tab', () => {
  it('is active on the three pages and their sub-paths', () => {
    for (const p of ['/projection', '/recurring', '/analysis', '/analysis/bank', '/analysis/bank/acct_test_bank']) {
      expect(isInsightsActive(p)).toBe(true)
    }
  })

  it('is not active elsewhere', () => {
    for (const p of ['/', '/banks', '/cards/acct_test_card', '/upload', '/settings', '/projections', '/recurringx']) {
      expect(isInsightsActive(p)).toBe(false)
    }
  })

  it('names the page a path belongs to', () => {
    expect(insightsPageOf('/analysis/cards')).toBe('/analysis')
    expect(insightsPageOf('/recurring')).toBe('/recurring')
    expect(insightsPageOf('/')).toBeNull()
  })

  it('opens on the recurring charges, the first page of the switch', () => {
    expect(INSIGHTS_DEFAULT).toBe('/recurring')
    expect(INSIGHTS_PAGES[0].href).toBe(INSIGHTS_DEFAULT)
  })
})
