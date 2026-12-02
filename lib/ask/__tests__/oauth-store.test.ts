// lib/ask/__tests__/oauth-store.test.ts
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '../../db/__tests__/test-db'

let db: TestDb
let store: typeof import('../oauth/store')
let prisma: typeof import('../../db/client').prisma

const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url')
const VERIFIER = 'v'.repeat(50)
const REDIRECT = 'http://localhost:9999/cb'

async function newPerson(id: string, role = 'admin') {
  await prisma.person.create({ data: { id, name: `Person ${id}`, role } })
}
async function connect(personId = 'p1') {
  const { clientId } = await store.registerClient('Test App', [REDIRECT])
  const code = await store.createCode({ clientId, personId, redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
  const tokens = await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER })
  return { clientId, code, tokens: tokens! }
}

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  store = await import('../oauth/store')
  prisma = (await import('../../db/client')).prisma
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})
beforeEach(async () => {
  await store.revokeAll()
  await prisma.person.deleteMany()
  await newPerson('p1')
})

describe('clients', () => {
  it('registers and reads back, cleaning the name', async () => {
    const { clientId } = await store.registerClient('  Cla\u0000ude\n ' + 'x'.repeat(100), ['http://a/cb'])
    const c = await store.getClient(clientId)
    expect(c!.redirectUris).toEqual(['http://a/cb'])
    expect(c!.name.length).toBe(60)
    expect(c!.name.startsWith('Claude x')).toBe(true)
    expect((await store.registerClient(' \u0001 ', []).then(r => store.getClient(r.clientId)))!.name).toBe('App')
    expect(await store.getClient('nope')).toBeNull()
  })
})

describe('codes', () => {
  it('works once', async () => {
    const { clientId, code } = await connect()
    const again = await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER })
    expect(again).toBeNull()
  })
  it('wrong verifier fails and burns the code', async () => {
    const { clientId } = await store.registerClient('A', [REDIRECT])
    const code = await store.createCode({ clientId, personId: 'p1', redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
    expect(await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: 'wrong' })).toBeNull()
    expect(await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER })).toBeNull()
    expect(await prisma.mcpAuthCode.count()).toBe(0)
  })
  it('wrong client or redirect fails', async () => {
    const { clientId } = await store.registerClient('A', [REDIRECT])
    const code = await store.createCode({ clientId, personId: 'p1', redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
    expect(await store.exchangeCode({ code, clientId, redirectUri: 'http://other/cb', codeVerifier: VERIFIER })).toBeNull()
  })
  it('expired code fails', async () => {
    const { clientId } = await store.registerClient('A', [REDIRECT])
    const code = await store.createCode({ clientId, personId: 'p1', redirectUri: REDIRECT, codeChallenge: challengeOf(VERIFIER) })
    await prisma.mcpAuthCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } })
    expect(await store.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER })).toBeNull()
  })
})

describe('tokens', () => {
  it('stores no raw token', async () => {
    const { code, tokens } = await connect()
    const rows = JSON.stringify([...(await prisma.mcpConnection.findMany()), ...(await prisma.mcpAuthCode.findMany()), ...(await prisma.mcpClient.findMany())])
    for (const secret of [tokens.accessToken, tokens.refreshToken, code]) expect(rows).not.toContain(secret)
    expect(tokens.expiresIn).toBe(3600)
  })
  it('verifies an access token', async () => {
    const { tokens } = await connect()
    const v = await store.verifyAccess(tokens.accessToken)
    expect(v!.personId).toBe('p1')
    expect(await store.verifyAccess('garbage')).toBeNull()
  })
  it('expired access fails', async () => {
    const { tokens } = await connect()
    await prisma.mcpConnection.updateMany({ data: { accessExpiresAt: new Date(Date.now() - 1000) } })
    expect(await store.verifyAccess(tokens.accessToken)).toBeNull()
  })
  it('touches lastUsedAt at most once a minute', async () => {
    const { tokens } = await connect()
    const old = new Date(Date.now() - 10 * 60_000)
    await prisma.mcpConnection.updateMany({ data: { lastUsedAt: old } })
    await store.verifyAccess(tokens.accessToken)
    const first = (await prisma.mcpConnection.findFirst())!.lastUsedAt
    expect(first.getTime()).toBeGreaterThan(old.getTime())
    await store.verifyAccess(tokens.accessToken)
    expect((await prisma.mcpConnection.findFirst())!.lastUsedAt.getTime()).toBe(first.getTime())
  })
  it('refresh rotates both tokens', async () => {
    const { clientId, tokens } = await connect()
    const next = (await store.refresh({ refreshToken: tokens.refreshToken, clientId }))!
    expect(next.accessToken).not.toBe(tokens.accessToken)
    expect(await store.verifyAccess(tokens.accessToken)).toBeNull()
    expect(await store.verifyAccess(next.accessToken)).not.toBeNull()
    expect(await store.refresh({ refreshToken: tokens.refreshToken, clientId })).toBeNull()
    expect(await store.refresh({ refreshToken: next.refreshToken, clientId: 'other' })).toBeNull()
    expect(await store.refresh({ refreshToken: next.refreshToken, clientId })).not.toBeNull()
  })
  it('refresh fails when expired or person demoted', async () => {
    const { clientId, tokens } = await connect()
    await prisma.person.update({ where: { id: 'p1' }, data: { role: 'member' } })
    expect(await store.refresh({ refreshToken: tokens.refreshToken, clientId })).toBeNull()
    await prisma.person.update({ where: { id: 'p1' }, data: { role: 'admin' } })
    await prisma.mcpConnection.updateMany({ data: { refreshExpiresAt: new Date(Date.now() - 1000) } })
    expect(await store.refresh({ refreshToken: tokens.refreshToken, clientId })).toBeNull()
  })
  it('revokeConnection stops access', async () => {
    const { tokens } = await connect()
    const id = (await store.verifyAccess(tokens.accessToken))!.connectionId
    expect(await store.revokeConnection(id)).toBe(true)
    expect(await store.revokeConnection(id)).toBe(false)
    expect(await store.verifyAccess(tokens.accessToken)).toBeNull()
  })
  it('deleting the person stops access', async () => {
    const { tokens } = await connect()
    await prisma.person.delete({ where: { id: 'p1' } })
    expect(await store.verifyAccess(tokens.accessToken)).toBeNull()
    expect(await prisma.mcpConnection.count()).toBe(0)
  })
  it('a demoted person is refused', async () => {
    const { tokens } = await connect()
    await prisma.person.update({ where: { id: 'p1' }, data: { role: 'member' } })
    expect(await store.verifyAccess(tokens.accessToken)).toBeNull()
  })
})

describe('owner counts as admin, like sessions', () => {
  it('an owner whose role says member can refresh and verify', async () => {
    const { tokens } = await connect()
    await prisma.person.update({ where: { id: 'p1' }, data: { role: 'member', owner: true } })
    expect(await store.verifyAccess(tokens.accessToken)).not.toBeNull()
    const next = await store.refresh({ refreshToken: tokens.refreshToken, clientId: (await prisma.mcpClient.findFirstOrThrow()).id })
    expect(next).not.toBeNull()
    expect(await store.verifyAccess(next!.accessToken)).not.toBeNull()
    await prisma.person.update({ where: { id: 'p1' }, data: { owner: false } })
    expect(await store.verifyAccess(next!.accessToken)).toBeNull()
  })
})

describe('listing and cleanup', () => {
  it('lists connections with ISO dates and person name', async () => {
    await connect()
    const [c] = await store.listConnections()
    expect(c.clientName).toBe('Test App')
    expect(c.personName).toBe('Person p1')
    expect(new Date(c.createdAt).toISOString()).toBe(c.createdAt)
    expect(new Date(c.lastUsedAt).toISOString()).toBe(c.lastUsedAt)
  })
  it('listConnections sweeps first: a connection idle past its refresh is not listed', async () => {
    await connect()
    await prisma.mcpConnection.updateMany({ data: { refreshExpiresAt: new Date(Date.now() - 1000) } })
    expect(await store.listConnections()).toEqual([])
    expect(await prisma.mcpConnection.count()).toBe(0)
  })
  it('bootCleanup: feature off forgets everything, on only sweeps', async () => {
    await connect()
    await prisma.mcpAuthCode.create({ data: { codeHash: 'b'.repeat(64), clientId: (await prisma.mcpClient.findFirstOrThrow()).id, personId: 'p1', redirectUri: REDIRECT, codeChallenge: 'x', expiresAt: new Date(Date.now() - 1000) } })
    await store.bootCleanup(true)
    expect(await prisma.mcpAuthCode.count()).toBe(0)
    expect(await prisma.mcpConnection.count()).toBe(1)
    await store.bootCleanup(false)
    expect(await prisma.mcpConnection.count()).toBe(0)
    expect(await prisma.mcpClient.count()).toBe(0)
  })
  it('revokeAll empties all three tables', async () => {
    await connect()
    await store.registerClient('B', [])
    await store.revokeAll()
    expect(await prisma.mcpClient.count()).toBe(0)
    expect(await prisma.mcpAuthCode.count()).toBe(0)
    expect(await prisma.mcpConnection.count()).toBe(0)
  })
  it('sweep removes expired codes, dead connections and stale unused clients', async () => {
    const { clientId } = await connect()
    const stale = (await store.registerClient('Stale', [])).clientId
    const fresh = (await store.registerClient('Fresh', [])).clientId
    await prisma.mcpClient.update({ where: { id: stale }, data: { createdAt: new Date(Date.now() - 2 * 24 * 3_600_000) } })
    await prisma.mcpAuthCode.create({ data: { codeHash: 'a'.repeat(64), clientId: fresh, personId: 'p1', redirectUri: REDIRECT, codeChallenge: 'x', expiresAt: new Date(Date.now() - 1000) } })
    await store.sweep()
    expect(await prisma.mcpAuthCode.count()).toBe(0)
    expect(await prisma.mcpClient.findUnique({ where: { id: stale } })).toBeNull()
    expect(await prisma.mcpClient.findUnique({ where: { id: fresh } })).not.toBeNull()
    expect(await prisma.mcpConnection.count()).toBe(1)
    await store.sweep(new Date(Date.now() + 40 * 24 * 3_600_000))
    expect(await prisma.mcpConnection.count()).toBe(0)
    expect(clientId).toBeTruthy()
  })
})
