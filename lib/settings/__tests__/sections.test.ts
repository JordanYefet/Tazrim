import { describe, expect, it } from 'vitest'
import { arrowTarget, enterOffset, groupOfAnchor, groupOfPath, tabIndex, visibleSections, visibleTabs, SETTINGS_TABS } from '../sections'

const ids = (t: { id: string }[]) => t.map(x => x.id)

describe('tabs by mode', () => {
  it('the login on, not the demo: all four, in order', () => {
    expect(ids(visibleTabs({ readOnly: false, auth: true }))).toEqual(['general', 'data', 'access', 'advanced'])
  })
  it('no login: no people or vault, so no third tab', () => {
    expect(ids(visibleTabs({ readOnly: false, auth: false }))).toEqual(['general', 'data', 'advanced'])
  })
  it('the read-only demo keeps only how the app looks: no accounts, data or system sections', () => {
    const demo = { readOnly: true, auth: false }
    expect(visibleSections('general', demo)).toEqual(['appearance', 'accessibility'])
    expect(visibleSections('data', demo)).toEqual([])
    expect(visibleSections('advanced', demo)).toEqual([])
    expect(ids(visibleTabs(demo))).toEqual(['general'])
  })
  it('the AI assistant section follows sign-in, and the demo hides it', () => {
    expect(visibleSections('advanced', { readOnly: false, auth: false })).toContain('ask')
    expect(visibleSections('advanced', { readOnly: true, auth: false })).not.toContain('ask')
  })
  it('the danger zone is last', () => {
    const adv = visibleSections('advanced', { readOnly: false, auth: true })
    expect(adv).toEqual(['topology', 'network', 'egress', 'signin', 'ask', 'debug', 'danger'])
  })
})

describe('anchors and paths', () => {
  it('finds the tab of a section, an alias, a path', () => {
    expect(groupOfAnchor('egress')).toBe('advanced')
    expect(groupOfAnchor('accounts')).toBe('data')
    expect(groupOfAnchor('https')).toBe('advanced')
    expect(groupOfAnchor('danger-zone')).toBe('advanced')
    expect(groupOfAnchor('somewhere')).toBeNull()
    expect(groupOfPath('/settings/access')).toBe('access')
    expect(groupOfPath('/settings/access/')).toBe('access')
    expect(groupOfPath('/settings')).toBeNull()
    expect(groupOfPath('/banks')).toBeNull()
  })
})

describe('direction of the content', () => {
  it('going to a tab further along comes in from the left (negative x), back from the right', () => {
    expect(enterOffset(0, 1, 16)).toBe(-16)
    expect(enterOffset(0, 3, 16)).toBe(-16)
    expect(enterOffset(3, 1, 16)).toBe(16)
  })
  it('no movement for the same tab or an unknown one', () => {
    expect(enterOffset(2, 2, 16)).toBe(0)
    expect(enterOffset(-1, 2, 16)).toBe(0)
    expect(enterOffset(2, -1, 16)).toBe(0)
  })
  it('the tab index follows the shown list, not the full one', () => {
    const shown = SETTINGS_TABS.filter(t => t.id !== 'access')
    expect(tabIndex(shown, 'advanced')).toBe(2)
    expect(tabIndex(shown, 'access')).toBe(-1)
    expect(tabIndex(shown, null)).toBe(-1)
  })
})

describe('arrow keys in a right-to-left bar', () => {
  it('left is further along, right is back, both stop at the ends', () => {
    expect(arrowTarget('ArrowLeft', 0, 4)).toBe(1)
    expect(arrowTarget('ArrowLeft', 3, 4)).toBe(3)
    expect(arrowTarget('ArrowRight', 2, 4)).toBe(1)
    expect(arrowTarget('ArrowRight', 0, 4)).toBe(0)
    expect(arrowTarget('Home', 2, 4)).toBe(0)
    expect(arrowTarget('End', 0, 4)).toBe(3)
    expect(arrowTarget('Tab', 0, 4)).toBeNull()
  })
})
