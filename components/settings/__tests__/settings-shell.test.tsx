import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let path = '/settings/data'
vi.mock('next/navigation', () => ({ usePathname: () => path, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

import { SettingsShell } from '../settings-shell'
import { SETTINGS_TABS } from '@/lib/settings/sections'

describe('SettingsShell', () => {
  it('server render: the pill is already on the current tab, only it is selected', () => {
    path = '/settings/data'
    const html = renderToStaticMarkup(<SettingsShell tabs={[...SETTINGS_TABS]} dotOn={null}><p>x</p></SettingsShell>)
    expect(html).toContain('--i:1')
    expect(html).toContain('--n:4')
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
    expect(html).toMatch(/id="settings-tab-data"[^>]*aria-selected="true"/)
    expect(html).not.toContain('data-dot')
  })

  it('the new-version dot sits on the named tab', () => {
    path = '/settings/general'
    const html = renderToStaticMarkup(<SettingsShell tabs={[...SETTINGS_TABS]} dotOn="general"><p>x</p></SettingsShell>)
    expect(html).toContain('יש גרסה חדשה')
    expect(html.indexOf('data-dot')).toBeGreaterThan(html.indexOf('settings-tab-general'))
    expect(html.indexOf('data-dot')).toBeLessThan(html.indexOf('settings-tab-data'))
  })
})
