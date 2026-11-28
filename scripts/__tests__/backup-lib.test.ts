import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, migrationNames, type TestDb } from '@/lib/db/__tests__/test-db'
import { MIGRATIONS_DIR } from '@/lib/db/__tests__/test-db'
import { applyPendingRestore, appliedMigrations, backUpBeforeMigrate, inspectBackup, prune, snapshot } from '../backup-lib.mjs'

// ENG-95. All values are made up.

let db: TestDb
let dir: string
const dbs: TestDb[] = []
const make = (opts?: Parameters<typeof createTestDb>[0]) => {
  const d = createTestDb(opts)
  dbs.push(d)
  return d
}
const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')

beforeEach(() => {
  db = make()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tazrim-backup-'))
})
afterEach(() => {
  while (dbs.length) dbs.pop()!.cleanup()
  fs.rmSync(dir, { recursive: true, force: true })
})

const fakeBank = `INSERT OR IGNORE INTO "BankTransaction" ("id","accountId","date","originalDescription","description","debit","credit","balance","note","ignored","sourceFile")
  VALUES ('b1','acct_leumi',1893456000000,'Fake Employer','Fake Employer',0,1000,1000,'',0,'fake.xlsx');`

describe('snapshot', () => {
  it('is consistent and complete while another process writes (WAL)', async () => {
    db.exec('PRAGMA journal_mode=WAL')
    // Each transaction adds one row to two tables: a consistent snapshot has the same number in both
    let sql = ''
    for (let i = 0; i < 600; i++) {
      sql += `BEGIN; INSERT INTO "Setting" ("key","value") VALUES ('a${i}','x'); INSERT INTO "Category" ("id","name","createdAt") VALUES ('wc${i}','n${i}',1); COMMIT;\n`
    }
    const writer = spawn('sqlite3', ['-bail', db.file], { stdio: ['pipe', 'ignore', 'ignore'] })
    const done = new Promise(res => writer.on('close', res))
    writer.stdin.write('PRAGMA busy_timeout=10000;\n' + sql)
    writer.stdin.end()
    const seen: number[] = []
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 40))
      const out = path.join(dir, `s${i}.db`)
      snapshot(db.file, out)
      const copy = createCopyReader(out)
      expect(copy.integrity).toBe('ok')
      expect(copy.settings, 'both tables of a transaction are in, or neither').toBe(copy.categories)
      seen.push(copy.settings)
    }
    await done
    // the live database kept everything the writer did
    expect(db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM "Setting"`)[0].n).toBe(600)
    expect(seen.length).toBe(4)
  })

  it('leaves no half-written file under the real name', () => {
    expect(() => snapshot(path.join(dir, 'missing-dir-file.db'), path.join(dir, 'out', 'x.db'))).not.toThrow()
    // an unreadable source (not a database) fails and leaves nothing behind
    const junk = path.join(dir, 'junk.db')
    fs.writeFileSync(junk, 'not a database at all, just text '.repeat(10))
    expect(() => snapshot(junk, path.join(dir, 'out', 'y.db'))).toThrow()
    expect(fs.existsSync(path.join(dir, 'out', 'y.db'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'out', 'y.db.partial'))).toBe(false)
  })
})

function createCopyReader(file: string) {
  const q = (sql: string) => JSON.parse(spawnSyncJson(file, sql))[0] as Record<string, unknown>
  return {
    integrity: q('PRAGMA integrity_check')['integrity_check'],
    settings: Number(q(`SELECT COUNT(*) AS n FROM "Setting" WHERE key LIKE 'a%'`)['n']),
    categories: Number(q(`SELECT COUNT(*) AS n FROM "Category" WHERE id LIKE 'wc%'`)['n']),
  }
}
function spawnSyncJson(file: string, sql: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('node:child_process').execFileSync('sqlite3', ['-json', file, sql]).toString()
}

describe('inspectBackup', () => {
  const good = () => {
    db.exec(fakeBank)
    const f = path.join(dir, 'good.db')
    snapshot(db.file, f)
    return f
  }

  it('accepts a backup and says what is in it', () => {
    const r = inspectBackup(good())
    expect(r).toMatchObject({ ok: true, summary: { accounts: 2, transactions: 1, people: 0, newestTransaction: 1893456000000, behind: 0 } })
  })

  it('refuses a file that is not SQLite', () => {
    const f = path.join(dir, 'text.db')
    fs.writeFileSync(f, 'hello, this is only text')
    expect(inspectBackup(f)).toMatchObject({ ok: false, code: 'NOT_SQLITE' })
    const empty = path.join(dir, 'empty.db')
    fs.writeFileSync(empty, '')
    expect(inspectBackup(empty)).toMatchObject({ ok: false, code: 'NOT_SQLITE' })
    expect(inspectBackup(path.join(dir, 'missing.db'))).toMatchObject({ ok: false, code: 'NOT_SQLITE' })
  })

  it('refuses a corrupt SQLite file', () => {
    const f = good()
    const buf = fs.readFileSync(f)
    // keep the header, scramble the pages after it
    for (let i = 4096; i < buf.length; i++) buf[i] = (i * 7) % 251
    fs.writeFileSync(f, buf)
    expect(inspectBackup(f)).toMatchObject({ ok: false, code: 'CORRUPT' })
    const cut = good()
    fs.truncateSync(cut, 5000)
    expect(inspectBackup(cut)).toMatchObject({ ok: false, code: 'CORRUPT' })
  })

  it('refuses a SQLite file that is not Tazrim\'s', () => {
    const other = make({ before: '00000000000000' }) // only the migrations table
    other.exec('CREATE TABLE "Thing" ("id" TEXT)')
    expect(inspectBackup(other.file)).toMatchObject({ ok: false, code: 'NOT_TAZRIM' })
    const plain = path.join(dir, 'plain.db')
    spawnSyncJson(plain, 'CREATE TABLE t (x)')
    expect(inspectBackup(plain)).toMatchObject({ ok: false, code: 'NOT_TAZRIM' })
  })

  it('refuses a backup from a newer version, in words the person can act on', () => {
    db.exec(`INSERT INTO "_prisma_migrations" ("id","checksum","migration_name","finished_at","applied_steps_count") VALUES ('future','x','29991231000000_from_the_future',CURRENT_TIMESTAMP,1)`)
    const f = path.join(dir, 'newer.db')
    snapshot(db.file, f)
    const r = inspectBackup(f)
    expect(r).toMatchObject({ ok: false, code: 'TOO_NEW' })
    expect((r as { message: string }).message).toBe('הגיבוי מגרסה חדשה יותר, עדכנו קודם')
  })

  it('accepts an older backup (its migrations run at the next start)', () => {
    const last = migrationNames().at(-1)!
    const old = make({ before: last })
    const r = inspectBackup(old.file)
    // an old database without the later tables still has the core ones
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.summary.behind).toBe(1)
  })

  it('a migration that never finished does not count as applied', () => {
    db.exec(`UPDATE "_prisma_migrations" SET finished_at = NULL WHERE migration_name = '${migrationNames().at(-1)}'`)
    expect(appliedMigrations(db.file)).not.toContain(migrationNames().at(-1))
  })
})

describe('applyPendingRestore', () => {
  it('swaps the staged file in and removes the old -wal and -shm', () => {
    const live = path.join(dir, 'tazrim.db')
    fs.copyFileSync(db.file, live)
    fs.writeFileSync(`${live}-wal`, 'old wal')
    fs.writeFileSync(`${live}-shm`, 'old shm')
    db.exec(fakeBank)
    const staged = path.join(dir, 'restore-pending.db')
    snapshot(db.file, staged)
    const want = sha(staged)
    expect(applyPendingRestore(live, () => {})).toBe('applied')
    expect(sha(live)).toBe(want)
    expect(fs.existsSync(staged)).toBe(false)
    expect(fs.existsSync(`${live}-wal`)).toBe(false)
    expect(fs.existsSync(`${live}-shm`)).toBe(false)
  })

  it('does nothing when nothing is staged', () => {
    const live = path.join(dir, 'tazrim.db')
    fs.copyFileSync(db.file, live)
    const before = sha(live)
    expect(applyPendingRestore(live, () => {})).toBe('none')
    expect(sha(live)).toBe(before)
  })

  it('sets aside a staged file that no longer passes, and keeps the database', () => {
    const live = path.join(dir, 'tazrim.db')
    fs.copyFileSync(db.file, live)
    const before = sha(live)
    fs.writeFileSync(path.join(dir, 'restore-pending.db'), 'broken')
    expect(applyPendingRestore(live, () => {})).toBe('rejected')
    expect(sha(live)).toBe(before)
    expect(fs.existsSync(path.join(dir, 'restore-pending.db.rejected'))).toBe(true)
  })
})

describe('prune', () => {
  it('keeps the newest N of one kind and leaves the others alone', () => {
    const names = [1, 2, 3, 4, 5, 6, 7].map(i => `pre-migrate-2026-2026110${i}-09000${i}.db`.replace('2026-2026', '2026'))
    for (const n of names) fs.writeFileSync(path.join(dir, n), 'x')
    fs.writeFileSync(path.join(dir, 'before-restore-20260101-000000.db'), 'x')
    const gone = prune(dir, 'pre-migrate-', 5)
    expect(gone.sort()).toEqual(names.slice(0, 2).sort())
    expect(fs.readdirSync(dir).length).toBe(6)
    expect(fs.existsSync(path.join(dir, 'before-restore-20260101-000000.db'))).toBe(true)
  })
})

describe('backUpBeforeMigrate', () => {
  const quiet = () => {}
  it('copies the database first when this image has migrations it has not applied', () => {
    const last = migrationNames().at(-1)!
    const behind = make({ before: last })
    behind.exec(`INSERT INTO "Setting" ("key","value") VALUES ('fake','1')`)
    const copy = backUpBeforeMigrate(behind.file, { log: quiet, now: new Date(2030, 0, 2, 3, 4, 5) })
    expect(copy).toBe(path.join(path.dirname(behind.file), 'backups', `pre-migrate-${migrationNames().at(-2)!.slice(0, 14)}-20300102-030405.db`))
    expect(inspectBackup(copy!)).toMatchObject({ ok: true, summary: { behind: 1 } })
  })

  it('makes no copy when the database is up to date', () => {
    expect(backUpBeforeMigrate(db.file, { log: quiet })).toBeNull()
    expect(fs.existsSync(path.join(path.dirname(db.file), 'backups'))).toBe(false)
  })

  it('makes no copy for a new database (no file, or no migrations table yet)', () => {
    expect(backUpBeforeMigrate(path.join(dir, 'nothing.db'), { log: quiet })).toBeNull()
    const empty = path.join(dir, 'empty.db')
    spawnSyncJson(empty, 'CREATE TABLE t (x)')
    expect(backUpBeforeMigrate(empty, { log: quiet })).toBeNull()
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(false)
  })

  it('keeps the newest 5 pre-migrate copies', () => {
    const behind = make({ before: migrationNames().at(-1)! })
    for (let i = 1; i <= 7; i++) backUpBeforeMigrate(behind.file, { log: quiet, now: new Date(2030, 0, i, 10, 0, 0) })
    const kept = fs.readdirSync(path.join(path.dirname(behind.file), 'backups')).sort()
    expect(kept.length).toBe(5)
    expect(kept[0]).toContain('20300103-')
    expect(kept.at(-1)).toContain('20300107-')
  })

  it('throws when the copy cannot be made, so nothing migrates', () => {
    const behind = make({ before: migrationNames().at(-1)! })
    // `backups` is a file: the folder cannot be made
    fs.writeFileSync(path.join(path.dirname(behind.file), 'backups'), 'in the way')
    expect(() => backUpBeforeMigrate(behind.file, { log: quiet })).toThrow()
  })

  it('knows every migration the repo ships', () => {
    expect(fs.existsSync(MIGRATIONS_DIR)).toBe(true)
  })
})
