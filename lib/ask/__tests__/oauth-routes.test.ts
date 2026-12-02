/**
 * OAuth 2.1 for Ask Tazrim (ENG-82, Task 8): metadata, registration, token, approve.
 * Real Request objects against the exported handlers on a migrated test database,
 * plus the MCP SDK's own client helpers against a tiny node:http server. Fake values only.
 */
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

let db: TestDb
let cookieJar = ''
let prisma: typeof import('@/lib/db/client').prisma
let store: typeof import('../oauth/store')
let r: {
  protectedResource: typeof import('@/app/.well-known/oauth-protected-resource/route')
  protectedResourceMcp: typeof import('@/app/.well-known/oauth-protected-resource/api/mcp/route')
  authServer: typeof import('@/app/.well-known/oauth-authorization-server/route')
  register: typeof import('@/app/api/mcp/oauth/register/route')
  token: typeof import('@/app/api/mcp/oauth/token/route')
  options: typeof import('@/app/api/mcp/oauth/options/route')
  approve: typeof import('@/app/api/mcp/oauth/approve/route')
}

const ENV = ['TAZRIM_MCP', 'TAZRIM_AUTH', 'TAZRIM_LOCAL_PORT', 'TAZRIM_LOCAL_SECRET', 'TAZRIM_READ_ONLY', 'TAZRIM_PORT', 'PORT', 'TAZRIM_HOST', 'TAZRIM_PROFILES', 'TAZRIM_HTTPS_PORT']
const VERIFIER = 'v'.repeat(50)
const REDIRECT = 'http://127.0.0.1:53682/callback'
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url')
const H = { host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000' }

function req(path: string, init: { method?: string; body?: string; type?: string; host?: string } = {}) {
  return new Request(`http://localhost:3000${path}`, {
    method: init.method ?? 'GET',
    headers: { ...H, ...(init.host ? { host: init.host, 'x-forwarded-host': init.host } : {}), ...(init.type ? { 'content-type': init.type } : {}) },
    body: init.body,
  })
}
const json = (path: string, body: unknown, host?: string) => req(path, { method: 'POST', type: 'application/json', body: JSON.stringify(body), host })
const form = (path: string, body: Record<string, string>) => req(path, { method: 'POST', type: 'application/x-www-form-urlencoded', body: new URLSearchParams(body).toString() })

async function signInAs(personId: string) {
  const { createSession } = await import('@/lib/auth/session')
  cookieJar = await createSession(personId, null)
}
async function newClient(uris = [REDIRECT]) {
  return (await store.registerClient('Test App', uris)).clientId
}
const approveBody = (clientId: string, extra: Record<string, unknown> = {}) => ({
  client_id: clientId, redirect_uri: REDIRECT, state: 'st4te', code_challenge: challengeOf(VERIFIER),
  code_challenge_method: 'S256', response_type: 'code', ...extra,
})

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  vi.doMock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (cookieJar && n === 'tazrim_session' ? { value: cookieJar } : undefined) }), headers: async () => new Headers() }))
  prisma = (await import('@/lib/db/client')).prisma
  store = await import('../oauth/store')
  r = {
    protectedResource: await import('@/app/.well-known/oauth-protected-resource/route'),
    protectedResourceMcp: await import('@/app/.well-known/oauth-protected-resource/api/mcp/route'),
    authServer: await import('@/app/.well-known/oauth-authorization-server/route'),
    register: await import('@/app/api/mcp/oauth/register/route'),
    token: await import('@/app/api/mcp/oauth/token/route'),
    options: await import('@/app/api/mcp/oauth/options/route'),
    approve: await import('@/app/api/mcp/oauth/approve/route'),
  }
})
afterAll(async () => {
  for (const k of ENV) delete process.env[k]
  await releasePrisma()
  db.cleanup()
})
beforeEach(async () => {
  for (const k of ENV) delete process.env[k]
  process.env.TAZRIM_MCP = '1'
  ;(await import('@/lib/settings/app-settings')).resetAppSettingsCache()
  ;(await import('@/lib/auth/rate-limit')).resetRateLimits()
  await store.revokeAll()
  await prisma.session.deleteMany()
  await prisma.person.deleteMany()
  const { hashPassword } = await import('@/lib/auth/password')
  await prisma.person.create({ data: { id: 'admin', name: 'Admin', role: 'admin', passwordHash: await hashPassword('correct horse 42') } })
  await prisma.person.create({ data: { id: 'member', name: 'Member', role: 'member', passwordHash: await hashPassword('member pass 42') } })
  cookieJar = ''
})

describe('metadata', () => {
  it('protected resource, both paths', async () => {
    for (const handler of [r.protectedResource.GET, r.protectedResourceMcp.GET]) {
      const res = await handler(req('/.well-known/oauth-protected-resource'))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ resource: 'http://localhost:3000/api/mcp', authorization_servers: ['http://localhost:3000'] })
    }
  })
  it('authorization server, exact fields', async () => {
    const res = await r.authServer.GET(req('/.well-known/oauth-authorization-server'))
    expect(await res.json()).toEqual({
      issuer: 'http://localhost:3000',
      authorization_endpoint: 'http://localhost:3000/mcp/authorize',
      token_endpoint: 'http://localhost:3000/api/mcp/oauth/token',
      registration_endpoint: 'http://localhost:3000/api/mcp/oauth/register',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    })
  })
  it('the authorization endpoint is the HTTPS name when HTTPS is on', async () => {
    process.env.TAZRIM_PROFILES = 'https,dns'
    process.env.TAZRIM_HOST = 'tazrim.internal'
    const body = await (await r.authServer.GET(req('/.well-known/oauth-authorization-server'))).json()
    expect(body.authorization_endpoint).toBe('https://tazrim.internal/mcp/authorize')
    process.env.TAZRIM_HTTPS_PORT = '8443'
    const again = await (await r.authServer.GET(req('/.well-known/oauth-authorization-server'))).json()
    expect(again.authorization_endpoint).toBe('https://tazrim.internal:8443/mcp/authorize')
  })
  it('404 when off or not from this computer', async () => {
    expect((await r.authServer.GET(req('/x', { host: '192.168.1.5:3001' }))).status).toBe(404)
    expect((await r.protectedResource.GET(req('/x', { host: '192.168.1.5:3001' }))).status).toBe(404)
    delete process.env.TAZRIM_MCP
    ;(await import('@/lib/settings/app-settings')).resetAppSettingsCache()
    expect((await r.authServer.GET(req('/x'))).status).toBe(404)
    expect((await r.protectedResourceMcp.GET(req('/x'))).status).toBe(404)
  })
})

describe('origin check (DNS rebinding and cross-site pages)', () => {
  const call = (path: string, handler: (r: Request) => Promise<Response>, headers: Record<string, string>, method = 'GET') =>
    handler(new Request(`http://localhost:3000${path}`, { method, headers: { host: 'localhost:3000', ...headers }, body: method === 'POST' ? '{}' : undefined }))
  const cases: [string, (r: Request) => Promise<Response>, string][] = [
    ['/.well-known/oauth-authorization-server', req => r.authServer.GET(req), 'GET'],
    ['/.well-known/oauth-protected-resource', req => r.protectedResource.GET(req), 'GET'],
    ['/.well-known/oauth-protected-resource/api/mcp', req => r.protectedResourceMcp.GET(req), 'GET'],
    ['/api/mcp/oauth/register', req => r.register.POST(req), 'POST'],
    ['/api/mcp/oauth/token', req => r.token.POST(req), 'POST'],
  ]
  it.each(cases)('%s: evil Origin and evil Host are 403; loopback Origin or none is let through', async (path, handler, method) => {
    expect((await call(path, handler, { origin: 'https://evil.example' }, method)).status).toBe(403)
    expect((await call(path, handler, { origin: 'null' }, method)).status).toBe(403)
    expect((await call(path, handler, { origin: 'http://localhost.evil.example' }, method)).status).toBe(403)
    expect((await call(path, handler, { 'x-forwarded-host': 'evil.example', host: 'evil.example' }, method)).status).toBe(404)
    for (const origin of ['http://localhost:3000', 'http://127.0.0.1:53682', 'https://[::1]:8443', 'http://localhost']) {
      expect((await call(path, handler, { origin }, method)).status).not.toBe(403)
    }
    expect((await call(path, handler, {}, method)).status).not.toBe(403)
  })
  it('gate: Host evil.example is refused, with or without an Origin', async () => {
    const { originAllowed } = await import('../gate')
    expect(originAllowed(new Headers({ host: 'evil.example' }))).toBe(false)
    expect(originAllowed(new Headers({ host: 'evil.example', origin: 'http://localhost:3000' }))).toBe(false)
    expect(originAllowed(new Headers({ host: 'localhost:3000' }))).toBe(true)
    expect(originAllowed(new Headers({ host: '[::1]:3000', origin: 'http://127.0.0.1:1' }))).toBe(true)
    expect(originAllowed(new Headers({}))).toBe(false)
  })
})

describe('register', () => {
  const reg = (body: unknown, host?: string) => r.register.POST(json('/api/mcp/oauth/register', body, host))
  it('accepts loopback redirects and answers 201', async () => {
    const res = await reg({ client_name: 'Claude Code', redirect_uris: [REDIRECT, 'http://localhost:1/x', 'http://[::1]:9/cb'] })
    expect(res.status).toBe(201)
    const b = await res.json()
    expect(b).toMatchObject({ client_name: 'Claude Code', redirect_uris: [REDIRECT, 'http://localhost:1/x', 'http://[::1]:9/cb'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] })
    expect((await store.getClient(b.client_id))!.name).toBe('Claude Code')
  })
  it.each([
    'https://evil.example/cb', 'http://192.168.1.5/cb', 'https://127.0.0.1/cb', 'http://127.0.0.1.evil.example/cb',
    'http://127.0.0.1/cb#frag', 'http://user:pw@127.0.0.1/cb', 'javascript:alert(1)', 'not a url', 'http://127.0.0.2/cb',
  ])('refuses %s', async uri => {
    const res = await reg({ client_name: 'A', redirect_uris: [uri] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_redirect_uri')
  })
  it('refuses no uris, too many, too long, a non-string', async () => {
    for (const uris of [[], undefined, Array(6).fill(REDIRECT), ['http://127.0.0.1/' + 'a'.repeat(200)], [5]]) {
      const res = await reg({ client_name: 'A', redirect_uris: uris })
      expect(res.status).toBe(400)
      expect(['invalid_redirect_uri', 'invalid_client_metadata']).toContain((await res.json()).error)
    }
  })
  it('a body over 4 KB or not JSON is invalid_client_metadata', async () => {
    const big = await reg({ client_name: 'x'.repeat(5000), redirect_uris: [REDIRECT] })
    expect(big.status).toBe(400)
    expect((await big.json()).error).toBe('invalid_client_metadata')
    const bad = await r.register.POST(req('/api/mcp/oauth/register', { method: 'POST', type: 'application/json', body: '{nope' }))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_client_metadata')
  })
  it('cleans the name, rate limits at 10, 404 off the door', async () => {
    const res = await reg({ client_name: '  Ap\u0000p  ', redirect_uris: [REDIRECT] })
    expect((await res.json()).client_name).toBe('App')
    expect((await reg({ redirect_uris: [REDIRECT] }, '192.168.1.5:3001')).status).toBe(404)
    for (let i = 0; i < 8; i++) expect((await reg({ redirect_uris: [REDIRECT] })).status).toBe(201)
    // 10 allowed in total (the 10th was above), the 11th is refused
    expect((await reg({ redirect_uris: [REDIRECT] })).status).toBe(201)
    expect((await reg({ redirect_uris: [REDIRECT] })).status).toBe(429)
  })
})

describe('token', () => {
  async function codeFor(clientId: string, verifier = VERIFIER) {
    return store.createCode({ clientId, personId: 'admin', redirectUri: REDIRECT, codeChallenge: challengeOf(verifier) })
  }
  const exchange = (p: Record<string, string>) => r.token.POST(form('/api/mcp/oauth/token', p))

  it('exchanges a code with a real S256 pair, then rotates the refresh token', async () => {
    const clientId = await newClient()
    const code = await codeFor(clientId)
    const res = await exchange({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: VERIFIER, resource: 'http://localhost:3000/api/mcp' })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('pragma')).toBe('no-cache')
    const t = await res.json()
    expect(t).toMatchObject({ token_type: 'Bearer', expires_in: 3600 })
    expect(await store.verifyAccess(t.access_token)).not.toBeNull()

    const ref = await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: clientId })
    expect(ref.status).toBe(200)
    const t2 = await ref.json()
    expect(t2.refresh_token).not.toBe(t.refresh_token)
    const old = await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: clientId })
    expect(old.status).toBe(400)
    expect((await old.json()).error).toBe('invalid_grant')
    expect(old.headers.get('cache-control')).toBe('no-store')
  })
  it('accepts JSON too', async () => {
    const clientId = await newClient()
    const code = await codeFor(clientId)
    const res = await r.token.POST(json('/api/mcp/oauth/token', { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: VERIFIER }))
    expect(res.status).toBe(200)
  })
  it('reused code and wrong verifier are invalid_grant', async () => {
    const clientId = await newClient()
    const code = await codeFor(clientId)
    const p = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: VERIFIER }
    expect((await exchange(p)).status).toBe(200)
    const again = await exchange(p)
    expect(again.status).toBe(400)
    expect((await again.json()).error).toBe('invalid_grant')
    const code2 = await codeFor(clientId)
    const wrong = await exchange({ ...p, code: code2, code_verifier: 'w'.repeat(50) })
    expect((await wrong.json()).error).toBe('invalid_grant')
  })
  it('other errors', async () => {
    const clientId = await newClient()
    const code = await codeFor(clientId)
    const base = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: VERIFIER }
    const err = async (p: Record<string, string>) => { const res = await exchange(p); expect(res.status).toBe(400); return (await res.json()).error }
    expect(await err({ ...base, grant_type: 'password' })).toBe('unsupported_grant_type')
    expect(await err({ ...base, code: '' })).toBe('invalid_request')
    const { code_verifier: _omit, ...noVerifier } = base
    void _omit
    expect(await err(noVerifier)).toBe('invalid_request')
    expect(await err({ ...base, client_id: 'nope' })).toBe('invalid_client')
    expect(await err({ ...base, resource: 'http://localhost:3000/other' })).toBe('invalid_target')
    expect(await err({ grant_type: 'refresh_token', client_id: clientId })).toBe('invalid_request')
    // none of those used the code
    expect((await exchange(base)).status).toBe(200)
  })
  it('404 off the door, 429 after 30 calls', async () => {
    expect((await r.token.POST(req('/api/mcp/oauth/token', { method: 'POST', host: '192.168.1.5:3001', type: 'application/x-www-form-urlencoded', body: 'grant_type=x' }))).status).toBe(404)
    for (let i = 0; i < 30; i++) await exchange({ grant_type: 'x' })
    expect((await exchange({ grant_type: 'x' })).status).toBe(429)
  })
})

describe('options and approve', () => {
  const approve = (body: unknown) => r.approve.POST(json('/api/mcp/oauth/approve', body))

  it('options: signed out 401, member 403, admin gets { passkey: null } with none registered', async () => {
    expect((await r.options.POST(json('/api/mcp/oauth/options', {}))).status).toBe(401)
    await signInAs('member')
    const m = await r.options.POST(json('/api/mcp/oauth/options', {}))
    expect(m.status).toBe(403)
    await signInAs('admin')
    const a = await r.options.POST(json('/api/mcp/oauth/options', {}))
    expect(a.status).toBe(200)
    expect(await a.json()).toEqual({ passkey: null })
  })
  it('approve and options need a JSON body: any other content type is 415', async () => {
    await signInAs('admin')
    const clientId = await newClient()
    const body = JSON.stringify(approveBody(clientId, { password: 'correct horse 42' }))
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
      expect((await r.approve.POST(req('/api/mcp/oauth/approve', { method: 'POST', type, body }))).status).toBe(415)
      expect((await r.options.POST(req('/api/mcp/oauth/options', { method: 'POST', type, body: '{}' }))).status).toBe(415)
    }
    expect((await approve(approveBody(clientId, { password: 'correct horse 42' }))).status).toBe(200)
  })
  it("the approve card's real request shape (jsonPost) is accepted by options and approve", async () => {
    const { jsonPost } = await import('@/components/ask/json-post')
    await signInAs('admin')
    const clientId = await newClient()
    const asRequest = (path: string, init: RequestInit) => new Request(`http://localhost:3000${path}`, { ...init, headers: { ...H, ...(init.headers as Record<string, string>) } })
    const opt = await r.options.POST(asRequest('/api/mcp/oauth/options', jsonPost({})))
    expect(opt.status).toBe(200)
    const app = await r.approve.POST(asRequest('/api/mcp/oauth/approve', jsonPost(approveBody(clientId, { password: 'correct horse 42' }))))
    expect(app.status).toBe(200)
  })
  it('a member gets 403 ADMIN_ONLY, signed out 401', async () => {
    const clientId = await newClient()
    expect((await approve(approveBody(clientId, { password: 'member pass 42' }))).status).toBe(401)
    await signInAs('member')
    const res = await approve(approveBody(clientId, { password: 'member pass 42' }))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('ADMIN_ONLY')
  })
  it('wrong password: 403 and no code', async () => {
    const clientId = await newClient()
    await signInAs('admin')
    const res = await approve(approveBody(clientId, { password: 'nope' }))
    expect(res.status).toBe(403)
    expect(await prisma.mcpAuthCode.count()).toBe(0)
  })
  it('admin with the password: redirect carries code and state, and the code works', async () => {
    const clientId = await newClient()
    await signInAs('admin')
    const res = await approve(approveBody(clientId, { password: 'correct horse 42' }))
    expect(res.status).toBe(200)
    const url = new URL((await res.json()).redirect)
    expect(`${url.origin}${url.pathname}`).toBe(REDIRECT)
    expect(url.searchParams.get('state')).toBe('st4te')
    const t = await r.token.POST(form('/api/mcp/oauth/token', { grant_type: 'authorization_code', code: url.searchParams.get('code')!, redirect_uri: REDIRECT, client_id: clientId, code_verifier: VERIFIER }))
    expect(t.status).toBe(200)
  })
  it('keeps an existing query on the redirect URI', async () => {
    const uri = 'http://localhost:7/cb?x=1'
    const clientId = await newClient([uri])
    await signInAs('admin')
    const res = await approve(approveBody(clientId, { redirect_uri: uri, password: 'correct horse 42' }))
    const url = new URL((await res.json()).redirect)
    expect(url.searchParams.get('x')).toBe('1')
    expect(url.searchParams.get('code')).toBeTruthy()
  })
  it('re-validates: unregistered redirect, unknown client, wrong method, missing challenge, long state: 400', async () => {
    const clientId = await newClient()
    await signInAs('admin')
    const pw = { password: 'correct horse 42' }
    for (const bad of [
      approveBody(clientId, { redirect_uri: 'http://127.0.0.1:1/other', ...pw }),
      approveBody('nope', pw),
      approveBody(clientId, { code_challenge_method: 'plain', ...pw }),
      approveBody(clientId, { response_type: 'token', ...pw }),
      approveBody(clientId, { code_challenge: '', ...pw }),
      approveBody(clientId, { state: 's'.repeat(501), ...pw }),
    ]) {
      expect((await approve(bad)).status).toBe(400)
    }
    expect(await prisma.mcpAuthCode.count()).toBe(0)
  })
  it('404 with the feature off, and with the login off', async () => {
    const clientId = await newClient()
    await signInAs('admin')
    process.env.TAZRIM_AUTH = 'off'
    expect((await approve(approveBody(clientId, { password: 'correct horse 42' }))).status).toBe(404)
    delete process.env.TAZRIM_AUTH
    delete process.env.TAZRIM_MCP
    ;(await import('@/lib/settings/app-settings')).resetAppSettingsCache()
    expect((await approve(approveBody(clientId, { password: 'correct horse 42' }))).status).toBe(404)
  })
})

describe('checkAuthorizeRequest', () => {
  it('accepts a good request, names the client, and rejects each bad part', async () => {
    const { checkAuthorizeRequest } = await import('../oauth/authorize')
    const clientId = await newClient()
    const good = { client_id: clientId, redirect_uri: REDIRECT, state: 's', code_challenge: challengeOf(VERIFIER), code_challenge_method: 'S256', response_type: 'code' }
    const ok = await checkAuthorizeRequest(good)
    expect(ok).toMatchObject({ ok: true, clientName: 'Test App' })
    for (const bad of [{ client_id: 'x' }, { redirect_uri: 'http://127.0.0.1:1/z' }, { code_challenge_method: 'plain' }, { response_type: 'token' }, { code_challenge: '' }, { code_challenge: 'abc' }, { code_challenge: challengeOf(VERIFIER) + 'a' }, { code_challenge: 'a'.repeat(42) + '+' }, { state: 'a'.repeat(501) }, { client_id: undefined }]) {
      expect((await checkAuthorizeRequest({ ...good, ...bad })).ok).toBe(false)
    }
    // state is optional
    expect((await checkAuthorizeRequest({ ...good, state: undefined })).ok).toBe(true)
  })

  it('accepts the registered loopback callback under another loopback name, and answers with the registered one', async () => {
    // Next.js rewrites 127.0.0.1 to localhost inside the sign-in redirect's next= address
    const { checkAuthorizeRequest } = await import('../oauth/authorize')
    const clientId = await newClient()
    const base = { client_id: clientId, state: 's', code_challenge: challengeOf(VERIFIER), code_challenge_method: 'S256', response_type: 'code' }
    const registered = new URL(REDIRECT)
    for (const alias of ['localhost', '[::1]', '127.0.0.1']) {
      const u = new URL(REDIRECT)
      u.hostname = alias
      const check = await checkAuthorizeRequest({ ...base, redirect_uri: u.toString() })
      expect(check).toMatchObject({ ok: true, redirectUri: REDIRECT })
    }
    // only the name may differ: another port or path is still refused
    const otherPort = new URL(REDIRECT)
    otherPort.hostname = 'localhost'
    otherPort.port = String(Number(registered.port || 80) + 1)
    expect((await checkAuthorizeRequest({ ...base, redirect_uri: otherPort.toString() })).ok).toBe(false)
    const otherPath = new URL(REDIRECT)
    otherPath.hostname = 'localhost'
    otherPath.pathname = '/elsewhere'
    expect((await checkAuthorizeRequest({ ...base, redirect_uri: otherPath.toString() })).ok).toBe(false)
  })
})

describe('the MCP SDK client can talk to it', () => {
  let server: Server
  let base: string
  let port: number
  const readBody = (m: IncomingMessage) => new Promise<string>(res => { const c: Buffer[] = []; m.on('data', d => c.push(d)); m.on('end', () => res(Buffer.concat(c).toString())) })

  beforeAll(async () => {
    server = createServer(async (m, out) => {
      const url = new URL(m.url!, 'http://localhost:3000')
      const body = m.method === 'POST' ? await readBody(m) : undefined
      const request = new Request(`http://localhost:3000${url.pathname}`, { method: m.method, headers: { host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'content-type': m.headers['content-type'] ?? 'text/plain' }, body })
      const routes: Record<string, (q: Request) => Promise<Response> | Response> = {
        '/.well-known/oauth-protected-resource/api/mcp': r.protectedResourceMcp.GET,
        '/.well-known/oauth-authorization-server': r.authServer.GET,
        '/api/mcp/oauth/register': r.register.POST,
        '/api/mcp/oauth/token': r.token.POST,
      }
      const handler = routes[url.pathname]
      const res = handler ? await handler(request) : new Response('no', { status: 404 })
      out.writeHead(res.status, Object.fromEntries(res.headers))
      out.end(Buffer.from(await res.arrayBuffer()))
    })
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
    port = (server.address() as AddressInfo).port
    base = `http://localhost:${port}`
  })
  afterAll(() => { server.close() })

  it('discovers, registers, and exchanges a code', async () => {
    process.env.TAZRIM_PORT = String(port) // the issuer, and so every URL in the documents, is this server
    const sdk = await import('@modelcontextprotocol/sdk/client/auth.js')
    const pr = await sdk.discoverOAuthProtectedResourceMetadata(`${base}/api/mcp`)
    expect(pr.resource).toBe(`${base}/api/mcp`)
    const meta = await sdk.discoverAuthorizationServerMetadata(base)
    expect(meta?.code_challenge_methods_supported).toEqual(['S256'])
    const info = await sdk.registerClient(base, { metadata: meta, clientMetadata: { client_name: 'SDK App', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } })
    expect(info.client_id).toBeTruthy()
    const code = await store.createCode({ clientId: info.client_id, personId: 'admin', redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
    const tokens = await sdk.exchangeAuthorization(base, { metadata: meta, clientInformation: info, authorizationCode: code, codeVerifier: VERIFIER, redirectUri: REDIRECT, resource: new URL(pr.resource) })
    expect(tokens.token_type.toLowerCase()).toBe('bearer')
    const again = await sdk.refreshAuthorization(base, { metadata: meta, clientInformation: info, refreshToken: tokens.refresh_token!, resource: new URL(pr.resource) })
    expect(again.access_token).toBeTruthy()
  })
})

describe('routing rules', () => {
  it('the approve page is bare (no sidebar) but not public; the OAuth steps before a token are public; options and approve are not', async () => {
    const c = await import('@/lib/auth/config')
    const { isSensitiveRoute } = await import('@/lib/log/route')
    expect(c.isBarePath('/mcp/authorize')).toBe(true)
    expect(c.isPublicPath('/mcp/authorize')).toBe(false)
    expect(c.isPublicPath('/api/mcp/oauth/options')).toBe(false)
    expect(c.isPublicPath('/api/mcp/oauth/approve')).toBe(false)
    expect(c.isPublicPath('/api/mcp/oauth/token')).toBe(true)
    expect(isSensitiveRoute('/api/mcp/oauth/token')).toBe(true)
  })
})
