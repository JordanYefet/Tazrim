import { describe, expect, it } from 'vitest'
import { networkHref, OLD_SETTINGS_PAGES, oldPageHref, settingsHomeHref } from '../network-redirect'
import { GROUP_SECTIONS } from '../sections'

describe('old Settings pages open their section in its tab', () => {
  it.each([
    ['appearance', {}, '/settings/general#appearance'],
    ['accessibility', {}, '/settings/general#accessibility'],
    ['updates', {}, '/settings/general#updates'],
    ['accounts', {}, '/settings/data#accounts'],
    ['accounts', { new: 'card' }, '/settings/data?new=card#accounts'],
    ['backup', {}, '/settings/data#backup'],
    ['projection', {}, '/settings/data#projection'],
    ['import-profiles', {}, '/settings/data#import-profiles'],
    ['people', {}, '/settings/access#people'],
    ['people', { recovered: '1' }, '/settings/access?recovered=1#people'],
    ['people', { open: 'device' }, '/settings/access?open=device#people'],
    ['vault', {}, '/settings/access#vault'],
    ['network', {}, '/settings/advanced'],
    ['network', { guide: 'reserve' }, '/settings/advanced?guide=reserve'],
    ['phones', { guide: 'reserve' }, '/settings/advanced?guide=reserve#phones'],
    ['https', {}, '/settings/advanced#https'],
    ['install', {}, '/settings/advanced#advanced'],
    ['egress', {}, '/settings/advanced#egress'],
    ['debug', {}, '/settings/advanced#debug'],
    ['danger', {}, '/settings/advanced#danger'],
  ])('/settings/%s %j → %s', (segment, params, to) => {
    expect(oldPageHref(segment, params)).toBe(to)
  })

  it('every old page is covered, and every section is the anchor of one tab', () => {
    expect(OLD_SETTINGS_PAGES.length).toBe(16)
    for (const seg of OLD_SETTINGS_PAGES) expect(oldPageHref(seg, {})).toMatch(/^\/settings\/(general|data|access|advanced)/)
    const sections = Object.values(GROUP_SECTIONS).flat()
    expect(new Set(sections).size).toBe(sections.length)
  })

  it('a made-up segment is no old page', () => {
    expect(oldPageHref('nothing-here', {})).toBeNull()
  })

  it('a guide id that is not a plain id is dropped', () => {
    expect(oldPageHref('phones', { guide: '"><x' })).toBe('/settings/advanced#phones')
    expect(networkHref('advanced', { guide: '"><x' })).toBe('/settings/advanced#advanced')
  })
})

describe('/settings itself', () => {
  it('is the first tab, keeping any query', () => {
    expect(settingsHomeHref({})).toBe('/settings/general')
    expect(settingsHomeHref({ x: '1' })).toBe('/settings/general?x=1')
  })
  it('?new= opens the add-account form, ?recovered=1 the people section', () => {
    expect(settingsHomeHref({ new: 'bank' })).toBe('/settings/data?new=bank#accounts')
    expect(settingsHomeHref({ recovered: '1' })).toBe('/settings/access?recovered=1#people')
  })
})
