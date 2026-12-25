import { describe, expect, it } from 'vitest'
import { DEFAULT_LIST_PREFS, formatListPrefs, parseListPrefs, withListPrefs, type ListPrefs } from '../list-prefs'

const prefs: ListPrefs = { sort: 'amount-desc', showIgnored: true, flow: 'out' }

/** As a page's search params */
const fill = (params: Record<string, string>, p: ListPrefs, kind: 'bank' | 'card') => withListPrefs(params, p, kind)

describe('the remembered list choices', () => {
  it('round-trip through the cookie', () => {
    expect(parseListPrefs(formatListPrefs(prefs))).toEqual(prefs)
    expect(parseListPrefs(formatListPrefs(DEFAULT_LIST_PREFS))).toEqual(DEFAULT_LIST_PREFS)
  })

  it('fall back to the defaults', () => {
    expect(parseListPrefs(undefined)).toEqual(DEFAULT_LIST_PREFS)
    expect(parseListPrefs('nope.x.sideways')).toEqual(DEFAULT_LIST_PREFS)
  })

  it('fill in what the URL leaves out', () => {
    expect(fill({ year: '2030' }, prefs, 'bank')).toEqual({ year: '2030', showIgnored: 'true', flow: 'out' })
    expect(fill({ year: '2030' }, prefs, 'card')).toEqual({ year: '2030', showIgnored: 'true' })
    expect(fill({ year: '2030' }, DEFAULT_LIST_PREFS, 'bank')).toEqual({ year: '2030' })
  })

  it('never override the URL', () => {
    expect(fill({ flow: 'in', showIgnored: 'false' }, prefs, 'bank')).toEqual({ flow: 'in', showIgnored: 'false' })
  })

  it('leave the side out where it could hide what the link is about', () => {
    expect(fill({ tx: 'row_1' }, prefs, 'bank').flow).toBeUndefined()
    expect(fill({ search: 'חנות' }, prefs, 'bank').flow).toBeUndefined()
    expect(fill({ category: 'משכורת' }, prefs, 'bank').flow).toBeUndefined()
  })
})
