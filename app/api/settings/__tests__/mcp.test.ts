// app/api/settings/__tests__/mcp.test.ts
// The Settings → Advanced section's two routes (ENG-82). Fake values only.
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

let db: TestDb
let cookieJar = ''
let mcp: typeof import('../mcp/route')
let conn: typeof import('../mcp/connections/[id]/route')
let store: typeof import('@/lib/ask/oauth/store')
let settings: typeof import('@/lib/settings/app-settings')

const REDIRECT = 'http://localhost:9999/cb'

async function signInAs(personId: string) {
  const { createSession } = await import('@/lib/auth/session')
  cookieJar = await createSession(personId, null)
}
async function connect(name = 'Test App') {
  const { createHash } = await import('node:crypto')
  const verifier = 'v'.repeat(50)
  const { clientId } = await store.registerClient(name, [REDIRECT])
  const code = await store.createCode({ clientId, personId: 'p-admin', redirectUri: REDIRECT, codeChallenge: createHash('sha256').update(verifier).digest('base64url') })
  await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: verifier })
}
const put = (body: unknown) => mcp.PUT(new Request('http://localhost:3000/api/settings/mcp', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const get = () => mcp.GET()
const del = (id: string) => conn.DELETE(new Request(`http://localhost:3000/api/settings/mcp/connections/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })
const counts = () => db.query(`SELECT (SELECT COUNT(*) FROM "McpClient") AS clients, (SELECT COUNT(*) FROM "McpConnection") AS connections`)[0]

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
    INSERT INTO "Person" ("id","name","createdAt","role","owner") VALUES ('p-admin','Admin',1900000001000,'admin',1);
    INSERT INTO "Person" ("id","name","createdAt","role","owner") VALUES ('p-member','Member',1900000002000,'member',0);
  `)
  usePrismaOn(db)
  vi.doMock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (cookieJar && n === 'tazrim_session' ? { value: cookieJar } : undefined) }), headers: async () => new Headers() }))
  mcp = await import('../mcp/route')
  conn = await import('../mcp/connections/[id]/route')
  store = await import('@/lib/ask/oauth/store')
  settings = await import('@/lib/settings/app-settings')
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})
beforeEach(async () => {
  delete process.env.TAZRIM_MCP
  await store.revokeAll()
  await settings.setAppSetting('mcp', null)
  await signInAs('p-admin')
})
afterEach(() => {
  delete process.env.TAZRIM_MCP
})

describe('/api/settings/mcp', () => {
  it('a member is refused every call and nothing changes', async () => {
    await connect()
    await signInAs('p-member')
    for (const res of [await get(), await put({ enabled: true }), await del('x')]) {
      expect(res.status).toBe(403)
      expect((await res.json()).code).toBe('ADMIN_ONLY')
    }
    expect(settings.getMcpEnabled()).toBe(false)
    expect(counts()).toEqual({ clients: 1, connections: 1 })
  })

  it('GET shows the switch, the address and the connections', async () => {
    await connect('Claude')
    const body = await (await get()).json()
    expect(body).toMatchObject({ enabled: false, locked: false, address: 'http://localhost:3000/api/mcp' })
    expect(body.connections).toHaveLength(1)
    expect(body.connections[0]).toMatchObject({ clientName: 'Claude', personName: 'Admin' })
  })

  it('PUT turns it on, and off again, which forgets every app', async () => {
    expect((await put({ enabled: true })).status).toBe(200)
    expect(settings.getMcpEnabled()).toBe(true)
    await connect()
    expect(counts()).toEqual({ clients: 1, connections: 1 })
    expect((await put({ enabled: false })).status).toBe(200)
    expect(settings.getMcpEnabled()).toBe(false)
    expect(counts()).toEqual({ clients: 0, connections: 0 })
  })

  it('PUT with anything but a boolean is a 400', async () => {
    for (const body of [{}, { enabled: 'yes' }, { enabled: 1 }, null]) expect((await put(body)).status).toBe(400)
    expect((await mcp.PUT(new Request('http://x', { method: 'PUT', body: '{' }))).status).toBe(400)
  })

  it('PUT while TAZRIM_MCP is set is a 409, and apps are kept', async () => {
    process.env.TAZRIM_MCP = '1'
    await connect()
    const res = await put({ enabled: false })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('ההגדרה הזאת נקבעת בקובץ .env')
    expect(counts()).toEqual({ clients: 1, connections: 1 })
    expect(await (await get()).json()).toMatchObject({ enabled: true, locked: true })
  })

  it('DELETE removes one connection; an unknown id is a 404', async () => {
    await connect('One')
    await connect('Two')
    const [first] = (await (await get()).json()).connections
    expect((await del(first.id)).status).toBe(200)
    const left = (await (await get()).json()).connections
    expect(left).toHaveLength(1)
    expect(left[0].id).not.toBe(first.id)
    expect((await del('nope')).status).toBe(404)
  })
})
