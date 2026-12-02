// /mcp/authorize hardening (ENG-82): never framed, and the password form only for people who have one.
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ApproveCard } from '@/components/ask/approve-card'
import nextConfig from '../../../next.config'

const request = {
  client_id: 'c1', redirect_uri: 'http://127.0.0.1:1/cb', state: 's', code_challenge: 'a'.repeat(43),
  code_challenge_method: 'S256' as const, response_type: 'code' as const,
}
const html = (hasPassword: boolean) => renderToStaticMarkup(<ApproveCard clientName="Fake App" request={request} hasPassword={hasPassword} />)

describe('the approve card', () => {
  it('shows the password form only when the person has a password', () => {
    expect(html(true)).toContain('אישור עם סיסמה')
    expect(html(false)).not.toContain('אישור עם סיסמה')
    expect(html(false)).not.toContain('type="password"')
    expect(html(false)).toContain('אישור עם מפתח')
  })
})

describe('headers of /mcp/authorize', () => {
  it('forbid framing in both ways', async () => {
    const rules = await nextConfig.headers!()
    const rule = rules.find(r => r.source === '/mcp/authorize')
    expect(rule).toBeDefined()
    const h = Object.fromEntries(rule!.headers.map(x => [x.key.toLowerCase(), x.value]))
    expect(h['content-security-policy']).toBe("frame-ancestors 'none'")
    expect(h['x-frame-options']).toBe('DENY')
  })
})
