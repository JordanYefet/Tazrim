import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'

// ENG-95: download, upload, restore, with the login off (this machine only) and on (who may, and the identity check).
// Everything is made up.

const LOCAL = { host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'x-forwarded-for': '127.0.0.1' }
const REMOTE = { host: 'localhost:3000', 'x-forwarded-host': 'tazrim.home.arpa', 'x-forwarded-for': '192.168.1.20' }

let db: TestDb
let cookieJar = ''
const dir = () => path.dirname(db.file)

type Route = 'options' | 'copies' | 'download' | 'upload' | 'restore'
async function call(route: Route, method: 'GET' | 'POST', opts: { json?: unknown; bytes?: Buffer | string; headers?: Record<string, string> } = {}) {
  const mod = await import(/* @vite-ignore */ `@/app/api/backup/${route}/route`)
  const body = opts.bytes !== undefined ? opts.bytes : opts.json !== undefined ? JSON.stringify(opts.json) : undefined
  const res: Response = await mod[method](
    new Request(`http://localhost:3000/api/backup/${route}`, {
      method,
      headers: { ...(opts.json !== undefined ? { 'content-type': 'application/json' } : opts.bytes !== undefined ? { 'content-type': 'application/octet-stream', 'content-length': String(Buffer.byteLength(opts.bytes)) } : {}), ...(opts.headers ?? LOCAL) },
      body: body as BodyInit | undefined,
    })
  )
  return res
}
const asJson = async (res: Response) => ({ status: res.status, body: await res.json().catch(() => ({})) })

/** A real backup file made from the test database, plus one made-up transaction */
async function aBackup(extraSql = '') {
  const { snapshot } = await import('@/scripts/backup-lib.mjs')
  const src = (await import('@/lib/db/__tests__/test-db')).createTestDb()
  src.exec(`INSERT INTO "BankTransaction" ("id","accountId","date","originalDescription","description","debit","credit","balance","note","ignored","sourceFile")
    VALUES ('b9','acct_leumi',1893456000000,'Fake Employer','Fake Employer',0,1000,1000,'',0,'fake.xlsx'); ${extraSql}`)
  const out = path.join(dir(), 'make-backup.db')
  snapshot(src.file, out)
  src.cleanup()
  const bytes = fs.readFileSync(out)
  fs.rmSync(out)
  return bytes
}
const liveBytes = () => fs.readFileSync(db.file)

beforeAll(async () => {
  db = createTestDb()
  db.exec(`
    INSERT INTO "Person" ("id","name","createdAt","role","owner") VALUES ('p-admin','Admin',1900000001000,'admin',1);
    INSERT INTO "Person" ("id","name","createdAt","role","owner") VALUES ('p-member','Member',1900000002000,'member',0);
  `)
  usePrismaOn(db)
  vi.doMock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (cookieJar && n === 'tazrim_session' ? { value: cookieJar } : undefined) }), headers: async () => new Headers() }))
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})
beforeEach(async () => {
  ;(await import('@/lib/auth/rate-limit')).resetRateLimits()
})
afterEach(() => {
  vi.unstubAllEnvs()
  for (const n of ['backups', 'restore-upload']) fs.rmSync(path.join(dir(), n), { recursive: true, force: true })
  fs.rmSync(path.join(dir(), 'restore-pending.db'), { force: true })
})

describe('with the login off (this machine only)', () => {
  beforeEach(() => {
    vi.stubEnv('TAZRIM_AUTH', 'off')
  })

  it('downloads a consistent, valid backup named by date and time', async () => {
    const res = await call('download', 'POST', { json: {} })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="tazrim-backup-\d{4}-\d{2}-\d{2}-\d{4}\.db"$/)
    const bytes = Buffer.from(await res.arrayBuffer())
    expect(bytes.subarray(0, 15).toString()).toBe('SQLite format 3')
    expect(Number(res.headers.get('content-length'))).toBe(bytes.length)
    const file = path.join(dir(), 'got.db')
    fs.writeFileSync(file, bytes)
    const { inspectBackup } = await import('@/scripts/backup-lib.mjs')
    expect(inspectBackup(file)).toMatchObject({ ok: true })
    fs.rmSync(file)
    // the temp file is gone once the stream ended
    await new Promise(r => setTimeout(r, 50))
    expect(fs.readdirSync(dir()).filter(n => n.startsWith('.download-'))).toEqual([])
  })

  it('refuses a request from another device', async () => {
    const res = await asJson(await call('download', 'POST', { json: {}, headers: REMOTE }))
    expect(res.status).toBe(403)
    expect(res.body.code).toBe('NOT_LOCAL')
  })

  it('restores: upload checks, restore stages, the live database waits for the restart', async () => {
    const before = liveBytes()
    const up = await asJson(await call('upload', 'POST', { bytes: await aBackup() }))
    expect(up.status).toBe(200)
    expect(up.body.summary).toMatchObject({ accounts: 2, transactions: 1, newestTransaction: 1893456000000 })
    expect(liveBytes().equals(before)).toBe(true)
    expect(fs.existsSync(path.join(dir(), 'restore-pending.db'))).toBe(false)

    const done = await asJson(await call('restore', 'POST', { json: { id: up.body.id } }))
    expect(done.status).toBe(200)
    expect(done.body).toMatchObject({ ok: true, restart: 'manual' }) // not in Docker: nothing restarts the server
    expect(done.body.safetyCopy).toMatch(/^before-restore-\d{8}-\d{6}\.db$/)
    expect(fs.existsSync(path.join(dir(), 'backups', done.body.safetyCopy))).toBe(true)
    expect(fs.existsSync(path.join(dir(), 'restore-pending.db'))).toBe(true)
    expect(fs.readdirSync(path.join(dir(), 'restore-upload'))).toEqual([])
    expect(liveBytes().equals(before)).toBe(true)

    // the next start swaps it in
    const { applyPendingRestore, inspectBackup } = await import('@/scripts/backup-lib.mjs')
    const swapDb = createTestDb()
    fs.copyFileSync(path.join(dir(), 'restore-pending.db'), path.join(path.dirname(swapDb.file), 'restore-pending.db'))
    expect(applyPendingRestore(swapDb.file, () => {})).toBe('applied')
    expect(inspectBackup(swapDb.file)).toMatchObject({ ok: true, summary: { transactions: 1 } })
    swapDb.cleanup()
  })

  it('in Docker the process exits a moment after answering', async () => {
    vi.stubEnv('TAZRIM_IN_DOCKER', '1')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    vi.useFakeTimers()
    try {
      const up = await asJson(await call('upload', 'POST', { bytes: await aBackup() }))
      const done = await asJson(await call('restore', 'POST', { json: { id: up.body.id } }))
      expect(done.body.restart).toBe('automatic')
      expect(exit).not.toHaveBeenCalled()
      vi.advanceTimersByTime(2000)
      expect(exit).toHaveBeenCalledWith(0)
    } finally {
      vi.useRealTimers()
      exit.mockRestore()
    }
  })

  it('refuses files that are not a Tazrim backup, and nothing changes', async () => {
    const before = liveBytes()
    const good = await aBackup()
    const corrupt = Buffer.from(good)
    for (let i = 4096; i < corrupt.length; i++) corrupt[i] = (i * 7) % 251
    const foreign = path.join(dir(), 'foreign.db')
    const { execFileSync } = await import('node:child_process')
    execFileSync('sqlite3', [foreign, 'CREATE TABLE t (x); INSERT INTO t VALUES (1);'])
    const cases: [string, Buffer | string, number, string][] = [
      ['text', 'just some words', 422, 'NOT_SQLITE'],
      ['corrupt', corrupt, 422, 'CORRUPT'],
      ['foreign', fs.readFileSync(foreign), 422, 'NOT_TAZRIM'],
    ]
    for (const [label, bytes, status, code] of cases) {
      const r = await asJson(await call('upload', 'POST', { bytes }))
      expect([label, r.status, r.body.code]).toEqual([label, status, code])
    }
    const newer = await asJson(
      await call('upload', 'POST', {
        bytes: await aBackup(`INSERT INTO "_prisma_migrations" ("id","checksum","migration_name","finished_at","applied_steps_count") VALUES ('f','x','29991231000000_future',CURRENT_TIMESTAMP,1);`),
      })
    )
    expect(newer.status).toBe(422)
    expect(newer.body).toMatchObject({ code: 'TOO_NEW', error: 'הגיבוי מגרסה חדשה יותר, עדכנו קודם' })
    fs.rmSync(foreign)
    expect(liveBytes().equals(before)).toBe(true)
    expect(fs.existsSync(path.join(dir(), 'restore-pending.db'))).toBe(false)
    expect(fs.readdirSync(path.join(dir(), 'restore-upload'))).toEqual([])
    // and restore does not take an id that was never uploaded
    expect((await asJson(await call('restore', 'POST', { json: { id: 'a'.repeat(24) } }))).status).toBe(404)
    expect((await asJson(await call('restore', 'POST', { json: { id: '../../x' } }))).status).toBe(400)
  })

  it('refuses a file over the size limit before reading it', async () => {
    const mod = await import('@/lib/backup')
    const res = await call('upload', 'POST', { bytes: 'x', headers: { ...LOCAL, 'content-length': String(mod.MAX_UPLOAD_BYTES + 1) } })
    expect(res.status).toBe(413)
  })

  it('lists the kept copies and downloads one by name, nothing else', async () => {
    const backups = path.join(dir(), 'backups')
    fs.mkdirSync(backups, { recursive: true })
    fs.writeFileSync(path.join(backups, 'pre-migrate-20261101000000-20261101-090000.db'), 'copy bytes')
    fs.writeFileSync(path.join(backups, 'notes.txt'), 'not a copy')
    const list = await asJson(await call('copies', 'GET'))
    expect(list.body.copies.map((c: { name: string; kind: string; bytes: number }) => [c.name, c.kind, c.bytes])).toEqual([['pre-migrate-20261101000000-20261101-090000.db', 'pre-migrate', 10]])
    const got = await call('download', 'POST', { json: { name: 'pre-migrate-20261101000000-20261101-090000.db' } })
    expect(await got.text()).toBe('copy bytes')
    for (const name of ['../tazrim.db', 'notes.txt', 'pre-migrate-../../x.db', 'pre-migrate-nothere.db']) {
      expect((await call('download', 'POST', { json: { name } })).status, name).toBe(404)
    }
  })
})

describe('with the login on', () => {
  it('a member is refused every route', async () => {
    const { createSession } = await import('@/lib/auth/session')
    cookieJar = await createSession('p-member', null)
    for (const [route, method] of [['options', 'POST'], ['copies', 'GET'], ['download', 'POST'], ['upload', 'POST'], ['restore', 'POST']] as [Route, 'GET' | 'POST'][]) {
      const r = await asJson(await call(route, method, { ...(method === 'POST' ? { json: {} } : {}), headers: REMOTE }))
      expect([route, r.status, r.body.code]).toEqual([route, 403, 'ADMIN_ONLY'])
    }
  })

  it('signed out is refused', async () => {
    cookieJar = ''
    expect((await call('copies', 'GET', { headers: REMOTE })).status).toBe(401)
  })

  it('an admin without the identity check gets no file and no restore', async () => {
    const { createSession } = await import('@/lib/auth/session')
    cookieJar = await createSession('p-admin', null)
    const noProof = await asJson(await call('download', 'POST', { json: {}, headers: REMOTE }))
    expect([noProof.status, noProof.body.code]).toEqual([403, 'NOT_CONFIRMED'])
    const wrong = await asJson(await call('download', 'POST', { json: { password: 'a fake wrong password' }, headers: REMOTE }))
    expect([wrong.status, wrong.body.code]).toEqual([403, 'NOT_CONFIRMED'])
    const up = await asJson(await call('upload', 'POST', { bytes: await aBackup(), headers: REMOTE }))
    expect(up.status).toBe(200) // checking a file changes nothing, so it needs no identity
    const before = liveBytes()
    const restore = await asJson(await call('restore', 'POST', { json: { id: up.body.id }, headers: REMOTE }))
    expect([restore.status, restore.body.code]).toEqual([403, 'NOT_CONFIRMED'])
    expect(liveBytes().equals(before)).toBe(true)
    expect(fs.existsSync(path.join(dir(), 'restore-pending.db'))).toBe(false)
  })

  it('an admin with their own password gets the file', async () => {
    const { createSession } = await import('@/lib/auth/session')
    const { setPassword } = await import('@/lib/auth/household')
    await setPassword('p-admin', 'a fake admin password 123') // signs the person out everywhere, so sign in after
    cookieJar = await createSession('p-admin', null)
    const res = await call('download', 'POST', { json: { password: 'a fake admin password 123' }, headers: REMOTE })
    expect(res.status).toBe(200)
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 15).toString()).toBe('SQLite format 3')
  })

  it('is closed in the read-only demo and while an update runs', async () => {
    const { createSession } = await import('@/lib/auth/session')
    cookieJar = await createSession('p-admin', null)
    vi.stubEnv('TAZRIM_READ_ONLY', '1')
    expect((await call('copies', 'GET', { headers: REMOTE })).status).toBe(403)
    expect((await call('upload', 'POST', { bytes: 'x', headers: REMOTE })).status).toBe(403)
    vi.unstubAllEnvs()
    const { setUpdating } = await import('@/lib/updates/paths')
    setUpdating(true)
    try {
      expect((await call('upload', 'POST', { bytes: 'x', headers: REMOTE })).status).toBe(409)
    } finally {
      setUpdating(false)
    }
  })
})
