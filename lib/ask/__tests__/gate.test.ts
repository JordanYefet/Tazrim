/**
 * The Ask Tazrim gate (ENG-82): the on/off switch (app setting `mcp`, locked by
 * TAZRIM_MCP) and the "this computer" door check, against a real migrated database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

let db: TestDb
let s: typeof import('@/lib/settings/app-settings')
let gate: typeof import('../gate')

const ENV = ['TAZRIM_MCP', 'TAZRIM_READ_ONLY', 'TAZRIM_LOCAL_PORT', 'TAZRIM_LOCAL_SECRET', 'TAZRIM_PORT', 'PORT']
const SECRET = 'x'.repeat(40)

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  s = await import('@/lib/settings/app-settings')
  gate = await import('../gate')
})
beforeEach(async () => {
  db.exec(`DELETE FROM "Setting" WHERE key LIKE 'app.%'`)
  for (const k of ENV) delete process.env[k]
  s.resetAppSettingsCache()
  await s.loadAppSettings()
})
afterAll(async () => {
  for (const k of ENV) delete process.env[k]
  await releasePrisma()
  db.cleanup()
})

const req = (headers: Record<string, string>) => new Headers(headers)

describe('mcpOn', () => {
  it('is off by default and on after the setting is saved', async () => {
    expect(gate.mcpOn()).toBe(false)
    await s.setAppSetting('mcp', true)
    expect(gate.mcpOn()).toBe(true)
    await s.setAppSetting('mcp', false)
    expect(gate.mcpOn()).toBe(false)
  })

  it('TAZRIM_MCP=1 turns it on and locks the setting', async () => {
    process.env.TAZRIM_MCP = '1'
    expect(gate.mcpOn()).toBe(true)
    expect((await s.getAppSettingsView()).mcp).toEqual({ value: true, locked: true })
    await expect(s.setAppSetting('mcp', false)).rejects.toMatchObject({ code: 'LOCKED' })
  })

  it('is off in read-only mode even when on', async () => {
    await s.setAppSetting('mcp', true)
    process.env.TAZRIM_READ_ONLY = '1'
    expect(gate.mcpOn()).toBe(false)
  })
})

describe('fromThisComputer', () => {
  it('with the door, only the door counts', () => {
    process.env.TAZRIM_LOCAL_PORT = '3001'
    process.env.TAZRIM_LOCAL_SECRET = SECRET
    expect(gate.fromThisComputer(req({ host: 'localhost:3000' }))).toBe(false)
    expect(gate.fromThisComputer(req({ host: 'localhost:3000', 'x-tazrim-local': SECRET }))).toBe(true)
  })

  it('without the door, the loopback headers decide', () => {
    expect(gate.fromThisComputer(req({ host: 'localhost:3000' }))).toBe(true)
    expect(gate.fromThisComputer(req({ host: '192.168.1.5:3001' }))).toBe(false)
    expect(gate.fromThisComputer(req({ host: 'localhost:3000', forwarded: 'for=1.2.3.4' }))).toBe(false)
  })
})

describe('issuer', () => {
  it('is the local address on the app port', () => {
    expect(gate.issuer()).toBe('http://localhost:3000')
    process.env.PORT = '4000'
    expect(gate.issuer()).toBe('http://localhost:4000')
    process.env.TAZRIM_PORT = '3005'
    expect(gate.issuer()).toBe('http://localhost:3005')
  })
})

describe('NOT_FOUND', () => {
  it('is a plain 404 JSON', async () => {
    const res = gate.NOT_FOUND()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})
