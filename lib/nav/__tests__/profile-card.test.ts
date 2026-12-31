import { describe, expect, it } from 'vitest'
import { avatarMark, profileRows } from '../profile-card'

describe('avatarMark', () => {
  it('maps each tone to its mark', () => {
    expect(avatarMark('idle', false)).toBe('none')
    expect(avatarMark('busy', false)).toBe('ring')
    expect(avatarMark('done', false)).toBe('done')
    expect(avatarMark('failed', false)).toBe('failed')
  })

  it('tells a waiting code from other attention', () => {
    expect(avatarMark('attention', true)).toBe('code')
    expect(avatarMark('attention', false)).toBe('alert')
  })
})

describe('profileRows', () => {
  it('shows everything for a signed-in person', () => {
    expect(profileRows({ signedIn: true })).toEqual(['who', 'sync', 'upload', 'accounts', 'settings', 'signout'])
  })

  it('drops the person rows with the login off', () => {
    expect(profileRows({ signedIn: false })).toEqual(['sync', 'upload', 'accounts', 'settings'])
  })

  it('has the categories on phones, where no sidebar shows them', () => {
    expect(profileRows({ signedIn: false, phone: true })).toEqual(['sync', 'upload', 'categories', 'accounts', 'settings'])
  })

  it('has no sync, accounts or settings in the read-only demo, only the look and accessibility', () => {
    expect(profileRows({ signedIn: false, readOnly: true })).toEqual(['upload', 'display'])
    expect(profileRows({ signedIn: false, readOnly: true, phone: true })).toEqual(['upload', 'categories', 'display'])
  })
})
