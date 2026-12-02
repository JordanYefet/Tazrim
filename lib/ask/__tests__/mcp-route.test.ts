/**
 * POST /api/mcp (ENG-82): door-only, token-checked, rate limited, logged without arguments.
 * Real Request objects against the exported handlers, on a migrated test database.
 */
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

let db: TestDb
let route: typeof import('@/app/api/mcp/route')
let store: typeof import('../oauth/store')
let buffer: typeof import('@/lib/log/buffer')
let rate: typeof import('@/lib/auth/rate-limit')
let prisma: typeof import('@/lib/db/client').prisma

const ENV = ['TAZRIM_MCP', 'TAZRIM_AUTH', 'TAZRIM_LOCAL_PORT', 'TAZRIM_LOCAL_SECRET', 'TAZRIM_READ_ONLY', 'TAZRIM_PORT', 'PORT']
const VERIFIER = 'v'.repeat(50)
const REDIRECT = 'http://localhost:9999/cb'
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url')
const TEN = ['list_accounts', 'list_categories', 'monthly_totals', 'spending_by_category', 'compare_periods', 'search_transactions', 'list_recurring', 'list_unusual', 'get_projection', 'project_what_if']

async function token(): Promise<{ accessToken: string; connectionId: string }> {
  const { clientId } = await store.registerClient('Test App', [REDIRECT])
  const code = await store.createCode({ clientId, personId: 'p1', redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
  const t = (await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER }))!
  const v = (await store.verifyAccess(t.accessToken))!
  return { accessToken: t.accessToken, connectionId: v.connectionId }
}

function post(body: unknown, opts: { host?: string; token?: string } = {}) {
  const headers: Record<string, string> = {
    host: opts.host ?? 'localhost:3000',
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  return new Request('http://localhost:3000/api/mcp', { method: 'POST', headers, body: JSON.stringify(body) })
}
const rpc = (method: string, params?: unknown, id = 1) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })
const INIT = rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  store = await import('../oauth/store')
  route = await import('@/app/api/mcp/route')
  buffer = await import('@/lib/log/buffer')
  rate = await import('@/lib/auth/rate-limit')
  prisma = (await import('@/lib/db/client')).prisma
})
afterAll(async () => {
  for (const k of ENV) delete process.env[k]
  await releasePrisma()
  db.cleanup()
})
beforeEach(async () => {
  for (const k of ENV) delete process.env[k]
  process.env.TAZRIM_MCP = '1'
  rate.resetRateLimits()
  await store.revokeAll()
  await prisma.person.deleteMany()
  await prisma.person.create({ data: { id: 'p1', name: 'Person One', role: 'admin' } })
})

describe('who gets an answer', () => {
  it('feature off: 404', async () => {
    delete process.env.TAZRIM_MCP
    const { accessToken } = await token().catch(() => ({ accessToken: 'x' }))
    expect((await route.POST(post(INIT, { token: accessToken }))).status).toBe(404)
  })
  it('phone port: 404 even with a valid token', async () => {
    const { accessToken } = await token()
    expect((await route.POST(post(INIT, { token: accessToken, host: '192.168.1.5:3001' }))).status).toBe(404)
  })
  it('no token: 401 with the resource metadata pointer', async () => {
    const res = await route.POST(post(INIT))
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe('Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"')
  })
  it('garbage token: 401', async () => {
    expect((await route.POST(post(INIT, { token: 'nope' }))).status).toBe(401)
  })
  it('valid token: initialize, then exactly the ten tools', async () => {
    const { accessToken } = await token()
    const init = await route.POST(post(INIT, { token: accessToken }))
    expect(init.status).toBe(200)
    const initBody = await init.json()
    expect(initBody.result.serverInfo.name).toBe('tazrim')
    expect(typeof initBody.result.instructions).toBe('string')
    const list = await route.POST(post(rpc('tools/list', undefined, 2), { token: accessToken }))
    expect(list.status).toBe(200)
    const names = (await list.json()).result.tools.map((t: { name: string }) => t.name)
    expect([...names].sort()).toEqual([...TEN].sort())
  })
  it('steers the model: affordability only through project_what_if, never hand arithmetic, compare a/b', async () => {
    const { accessToken } = await token()
    const init = await (await route.POST(post(INIT, { token: accessToken }))).json()
    const text: string = init.result.instructions
    expect(text).toContain("Affordability questions ('can we afford X', 'what if we spend/earn Y') are answered only with project_what_if")
    expect(text).toContain('Never add, subtract or take a percentage of any balance or amount from get_projection yourself.')
    expect(text).toContain('compare_periods: a is the earlier (baseline) period, b is the period being explained; delta = b − a.')
    const list = await (await route.POST(post(rpc('tools/list', undefined, 2), { token: accessToken }))).json()
    const tool = (n: string) => list.result.tools.find((t: { name: string }) => t.name === n)
    expect(tool('get_projection').description).toContain("It does not answer 'can we afford X'")
    expect(tool('project_what_if').description.startsWith('Use this for every affordability or')).toBe(true)
    expect(tool('compare_periods').description).toContain('Compares period A (the earlier, baseline period) with period B (the period being explained)')
    const props = tool('compare_periods').inputSchema.properties
    expect(props.a_from.description).toBe('Baseline (earlier) period, YYYY-MM')
    expect(props.b_to.description).toBe('Period being explained (later), YYYY-MM')
  })
  it('says which date card rows carry', async () => {
    const { accessToken } = await token()
    const list = await (await route.POST(post(rpc('tools/list', undefined, 2), { token: accessToken }))).json()
    const tool = (n: string) => list.result.tools.find((t: { name: string }) => t.name === n)
    expect(tool('search_transactions').description).toContain('Card rows are dated by purchase date; totals tools count card charges in their billing month.')
    expect(tool('list_accounts').description).toContain('For card accounts dataFrom and dataTo are purchase dates.')
  })
  it('after revokeConnection: 401', async () => {
    const { accessToken, connectionId } = await token()
    expect((await route.POST(post(INIT, { token: accessToken }))).status).toBe(200)
    await store.revokeConnection(connectionId)
    expect((await route.POST(post(INIT, { token: accessToken }))).status).toBe(401)
  })
  it('after revokeAll: 401; with the feature off: 404', async () => {
    const { accessToken } = await token()
    await store.revokeAll()
    expect((await route.POST(post(INIT, { token: accessToken }))).status).toBe(401)
    delete process.env.TAZRIM_MCP
    expect((await route.POST(post(INIT, { token: accessToken }))).status).toBe(404)
  })
  it('auth off from this computer: 200 without a token; phone port still 404', async () => {
    process.env.TAZRIM_AUTH = 'off'
    expect((await route.POST(post(INIT))).status).toBe(200)
    expect((await route.POST(post(INIT, { host: '192.168.1.5:3001' }))).status).toBe(404)
  })
  it('GET and DELETE: 405 after the checks, 404/401 before', async () => {
    const { accessToken } = await token()
    const h = { host: 'localhost:3000', authorization: `Bearer ${accessToken}` }
    expect((await route.GET(new Request('http://localhost:3000/api/mcp', { headers: h }))).status).toBe(405)
    expect((await route.DELETE(new Request('http://localhost:3000/api/mcp', { method: 'DELETE', headers: h }))).status).toBe(405)
    expect((await route.GET(new Request('http://localhost:3000/api/mcp', { headers: { host: 'localhost:3000' } }))).status).toBe(401)
  })
})

describe('Bearer header parsing', () => {
  const withAuth = (authorization: string) => route.POST(new Request('http://localhost:3000/api/mcp', {
    method: 'POST',
    headers: { host: 'localhost:3000', 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization },
    body: JSON.stringify(INIT),
  }))
  it('the scheme is case-insensitive', async () => {
    const { accessToken } = await token()
    expect((await withAuth(`bearer ${accessToken}`)).status).toBe(200)
    expect((await withAuth(`BEARER   ${accessToken}`)).status).toBe(200)
  })
  it('two tokens, an empty token and another scheme are 401', async () => {
    const { accessToken } = await token()
    expect((await withAuth(`Bearer ${accessToken} extra`)).status).toBe(401)
    expect((await withAuth('Bearer ')).status).toBe(401)
    expect((await withAuth('Bearer')).status).toBe(401)
    expect((await withAuth(`Basic ${accessToken}`)).status).toBe(401)
  })
})

describe('internal errors', () => {
  it('the client sees "Internal error" and the log holds the class and code, never the arguments or the message', async () => {
    const { accessToken } = await token()
    db.exec('ALTER TABLE "BankTransaction" RENAME TO "BankTransaction_gone"')
    try {
      const res = await route.POST(post(rpc('tools/call', { name: 'search_transactions', arguments: { text: 'SECRETSHOP-XYZ' } }), { token: accessToken }))
      const r = (await res.json()).result
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toBe('Internal error')
    } finally {
      db.exec('ALTER TABLE "BankTransaction_gone" RENAME TO "BankTransaction"')
    }
    const lines = buffer.entriesAfter(0).filter(e => e.source === 'mcp' && e.level === 'warn')
    const line = lines.at(-1)!
    expect(line.msg).toMatch(/^search_transactions failed: \w+( P\d{4})?$/)
    expect(JSON.stringify(lines)).not.toContain('SECRETSHOP')
    expect(JSON.stringify(lines)).not.toContain('BankTransaction')
  })
})

describe('origin check', () => {
  const withHeaders = (extra: Record<string, string>) =>
    new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { host: 'localhost:3000', 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...extra },
      body: JSON.stringify(INIT),
    })
  it('an evil Origin is 403 even with a valid token; a loopback Origin or none is fine', async () => {
    const { accessToken } = await token()
    const auth = { authorization: `Bearer ${accessToken}` }
    expect((await route.POST(withHeaders({ ...auth, origin: 'https://evil.example' }))).status).toBe(403)
    expect((await route.POST(withHeaders({ ...auth, origin: 'http://localhost:5173' }))).status).toBe(200)
    expect((await route.POST(withHeaders({ ...auth }))).status).toBe(200)
  })
  it('a Host that is not loopback is refused', async () => {
    const { accessToken } = await token()
    const res = await route.POST(withHeaders({ authorization: `Bearer ${accessToken}`, host: 'evil.example', 'x-forwarded-host': 'localhost:3000' }))
    expect([403, 404]).toContain(res.status)
    expect(res.status).not.toBe(200)
  })
  it('GET and DELETE are checked too', async () => {
    const h = { host: 'localhost:3000', origin: 'https://evil.example' }
    expect((await route.GET(new Request('http://localhost:3000/api/mcp', { headers: h }))).status).toBe(403)
    expect((await route.DELETE(new Request('http://localhost:3000/api/mcp', { method: 'DELETE', headers: h }))).status).toBe(403)
  })
})

describe('tools/call', () => {
  it('runs monthly_totals on the database', async () => {
    const { accessToken } = await token()
    const res = await route.POST(post(rpc('tools/call', { name: 'monthly_totals', arguments: { from: '2030-01', to: '2030-02', scope: 'bank' } }), { token: accessToken }))
    expect(res.status).toBe(200)
    const r = (await res.json()).result
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent.months).toHaveLength(2)
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent)
  })
  it('bad input becomes a tool error with the message', async () => {
    const { accessToken } = await token()
    const res = await route.POST(post(rpc('tools/call', { name: 'monthly_totals', arguments: { from: '2030-03', to: '2030-01', scope: 'bank' } }), { token: accessToken }))
    const r = (await res.json()).result
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toContain('from must not be after to')
  })
  it('logs the tool name, never the arguments', async () => {
    const { accessToken } = await token()
    await route.POST(post(rpc('tools/call', { name: 'search_transactions', arguments: { text: 'SECRETSHOP-XYZ' } }), { token: accessToken }))
    const lines = buffer.entriesAfter(0).filter(e => e.source === 'mcp')
    const line = lines.at(-1)!
    expect(line.msg).toMatch(/^POST \/api\/mcp tools\/call search_transactions → 200 · \d+ms$/)
    expect(line.data).toMatchObject({ route: 'POST /api/mcp', method: 'tools/call', tool: 'search_transactions', status: 200 })
    expect(JSON.stringify(lines)).not.toContain('SECRETSHOP-XYZ')
  })
  it('logs refused requests too, without reading their body (method unknown)', async () => {
    await route.POST(post(INIT))
    const line = buffer.entriesAfter(0).filter(e => e.source === 'mcp').at(-1)!
    expect(line.data).toMatchObject({ method: 'unknown', status: 401 })
  })
  it('logs only a clean method and tool name; an odd one is unknown', async () => {
    const { accessToken } = await token()
    await route.POST(post(rpc('tools/call', { name: 'x<script>alert(1)</script>', arguments: {} }), { token: accessToken }))
    let line = buffer.entriesAfter(0).filter(e => e.source === 'mcp').at(-1)!
    expect(line.data).toMatchObject({ method: 'tools/call', tool: 'unknown' })
    await route.POST(post(rpc('SECRET TEXT here', {}), { token: accessToken }))
    line = buffer.entriesAfter(0).filter(e => e.source === 'mcp').at(-1)!
    expect(line.data).toMatchObject({ method: 'unknown' })
    expect(JSON.stringify(line)).not.toContain('SECRET')
  })
  it('does not read a body announced as over 64 KB (logged unknown)', async () => {
    const { accessToken } = await token()
    const body = JSON.stringify(rpc('ping', { pad: 'p'.repeat(70_000) }))
    const res = await route.POST(new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { host: 'localhost:3000', 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${accessToken}`, 'content-length': String(body.length) },
      body,
    }))
    expect(res.status).toBeLessThan(500)
    const line = buffer.entriesAfter(0).filter(e => e.source === 'mcp').at(-1)!
    expect(line.data).toMatchObject({ method: 'unknown' })
  })
})

describe('rate limit', () => {
  it('the 121st call in a minute is 429', async () => {
    process.env.TAZRIM_AUTH = 'off'
    const ping = () => route.POST(post(rpc('ping')))
    for (let i = 0; i < 120; i++) expect((await ping()).status).toBe(200)
    expect((await ping()).status).toBe(429)
  })
})
