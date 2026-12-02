import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { AskSettings, type AskView } from '../ask-settings'

// Made-up values only.
const view = (extra: Partial<AskView> = {}): AskView => ({
  enabled: true,
  locked: false,
  address: 'http://localhost:3005/api/mcp',
  connections: [{ id: 'c1', clientName: 'Fake App', personName: 'Dana', createdAt: '2030-01-05T10:00:00.000Z', lastUsedAt: '2030-02-07T10:00:00.000Z' }],
  ...extra,
})
const html = (v: AskView) => renderToStaticMarkup(<AskSettings initial={v} />).replace(/<!-- -->/g, '')

describe('AskSettings', () => {
  it('shows the switch, the address, the app and the docs link', () => {
    const h = html(view())
    expect(h).toContain('לאפשר חיבור')
    expect(h).toContain('role="switch"')
    expect(h).toContain('aria-checked="true"')
    expect(h).toContain('http://localhost:3005/api/mcp')
    expect(h).toContain('<bdi>Fake App</bdi> · <bdi>Dana</bdi>')
    expect(h).toContain('aria-label="הסרה: Fake App"')
    expect(h).toContain('הסרה')
    expect(h).toContain('ai-agents.md')
  })
  it('on: not dimmed', () => {
    const h = html(view())
    expect(h).toMatch(/<section[^>]*aria-disabled="false"/)
    expect(h).not.toMatch(/<section[^>]*aria-disabled="false"[^>]*\bopacity-50/)
  })
  it('off: the address and the list stay, dimmed', () => {
    const h = html(view({ enabled: false }))
    expect(h).toContain('aria-checked="false"')
    expect(h).toContain('aria-disabled="true"')
    expect(h).toMatch(/<section[^>]*aria-disabled="true"[^>]*class="[^"]*\bopacity-50\b/)
    expect(h).toContain('http://localhost:3005/api/mcp')
    expect(h).toContain('Fake App')
  })
  it('empty list says so; locked says why', () => {
    const h = html(view({ connections: [], locked: true }))
    expect(h).toContain('עדיין לא חוברה אפליקציה.')
    expect(h).toContain('נקבע בקובץ .env')
  })
})
