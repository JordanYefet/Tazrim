import { describe, expect, it } from 'vitest'
import { browserNoiseLine, isBrowserNoise, splitBrowserNoise } from '../browser-noise'

describe('isBrowserNoise (ENG-143)', () => {
  it('knows Chrome\'s own hosts', () => {
    for (const h of ['clients2.google.com', 'update.googleapis.com', 'accounts.google.com', 'safebrowsing.googleapis.com', 'redirector.gvt1.com', 'r1---sn-abc.gvt1.com', 'edgedl.me.gvt1.com', 'Accounts.Google.com.']) {
      expect(isBrowserNoise(h)).toBe(true)
    }
  })
  it('leaves page hosts alone, including Google ones a page may need', () => {
    for (const h of ['www.google.com', 'www.googletagmanager.com', 'www.google-analytics.com', 'bank.example.co.il', 'evilgvt1.com', 'gvt1.com.example.org', '']) {
      expect(isBrowserNoise(h)).toBe(false)
    }
  })
  it('splits and words the line', () => {
    const r = splitBrowserNoise(['a.example.com', 'clients2.google.com', 'b.example.com'], h => h)
    expect(r.page).toEqual(['a.example.com', 'b.example.com'])
    expect(r.browser).toEqual(['clients2.google.com'])
    expect(browserNoiseLine(3)).toBe('ועוד 3 פניות של הדפדפן עצמו, לא צריך לאשר')
  })
})
