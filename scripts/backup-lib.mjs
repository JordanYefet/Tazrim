/**
 * Backup and restore of the SQLite database (ENG-95), shared by the app (lib/backup) and the
 * two start-up scripts (scripts/apply-pending-restore.mjs, scripts/backup-before-migrate.mjs).
 *
 * SQLite comes from node:sqlite, built into Node 22 (the image's Node): no native module to
 * build and nothing added to the image. It is loaded with process.getBuiltinModule so the
 * bundler never sees it. Snapshots are `VACUUM INTO`, which is consistent under WAL and works
 * while the app writes.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SQLITE_HEADER = 'SQLite format 3\0'
/** The tables every Tazrim database has had since the first migration that matters */
export const CORE_TABLES = ['Account', 'BankTransaction', 'CreditCardTransaction', 'Setting']
export const KEEP_COPIES = 5
export const PENDING_NAME = 'restore-pending.db'

export function openSqlite(file, options = {}) {
  const mod = process.getBuiltinModule?.('node:sqlite')
  if (!mod) throw new Error('node:sqlite is missing: Node 22.5 or newer is needed')
  const db = new mod.DatabaseSync(file, options ?? {})
  db.exec('PRAGMA busy_timeout = 10000')
  return db
}

const pad = n => String(n).padStart(2, '0')
/** YYYYMMDD-HHmmss in the process's time zone */
export const stamp = d =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const defaultMigrationsDir = () => path.join(root, 'prisma', 'migrations')

/** The database file in use: TAZRIM_DATABASE_URL, a relative file: URL resolving against prisma/ like Prisma does */
export function databaseFile(url = process.env.TAZRIM_DATABASE_URL) {
  const prismaDir = path.join(root, 'prisma')
  if (!url) return path.join(prismaDir, 'tazrim.db')
  if (!url.startsWith('file:')) throw new Error(`unsupported database URL (only file: is supported)`)
  const f = url.slice('file:'.length).split('?')[0]
  return path.isAbsolute(f) ? f : path.resolve(prismaDir, f)
}

/** VACUUM INTO a new file (written as <dest>.partial first, so a half-written copy never has its real name) */
export function snapshot(dbFile, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const partial = `${dest}.partial`
  fs.rmSync(partial, { force: true })
  const db = openSqlite(dbFile)
  try {
    db.exec(`VACUUM INTO '${partial.replace(/'/g, "''")}'`)
  } catch (e) {
    fs.rmSync(partial, { force: true })
    throw e
  } finally {
    db.close()
  }
  fs.rmSync(dest, { force: true })
  fs.renameSync(partial, dest)
  return dest
}

/** The migrations the image ships: the names of the folders in prisma/migrations */
export function migrationDirs(dir = defaultMigrationsDir()) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort()
}

/** Migrations a database has applied, or null when it has no _prisma_migrations (new or empty) */
export function appliedMigrations(dbFile) {
  if (!fs.existsSync(dbFile)) return null
  const db = openSqlite(dbFile)
  try {
    const has = db.prepare(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'`).get()
    if (!has) return null
    return db
      .prepare('SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')
      .all()
      .map(r => r.name)
  } finally {
    db.close()
  }
}

/** Deletes all but the newest `keep` files <prefix>*.db in `dir` (the name ends in its time); returns the names deleted */
export function prune(dir, prefix, keep = KEEP_COPIES) {
  if (!fs.existsSync(dir)) return []
  const key = n => /(\d{8}-\d{6})\.db$/.exec(n)?.[1] ?? ''
  const mine = fs
    .readdirSync(dir)
    .filter(f => f.startsWith(prefix) && f.endsWith('.db'))
    .sort((a, b) => key(a).localeCompare(key(b)) || a.localeCompare(b))
  const doomed = mine.slice(0, Math.max(0, mine.length - keep))
  for (const f of doomed) fs.rmSync(path.join(dir, f), { force: true })
  return doomed
}

const REFUSALS = {
  NOT_SQLITE: 'זה לא קובץ גיבוי של תזרים',
  CORRUPT: 'הקובץ פגום, אי אפשר לשחזר ממנו',
  NOT_TAZRIM: 'זה קובץ מסד נתונים, אבל לא של תזרים',
  TOO_NEW: 'הגיבוי מגרסה חדשה יותר, עדכנו קודם',
}
const refuse = code => ({ ok: false, code, message: REFUSALS[code] })

/**
 * Checks a file that may become the database, in this order: a SQLite header and
 * `PRAGMA integrity_check`; Tazrim's own tables; no migration the image doesn't know (a backup
 * from a newer version). An older backup is fine: migrations run on it at the next start.
 * Opens the file as given, so pass a copy, never the live database.
 * Returns { ok: true, summary } or { ok: false, code, message }.
 */
export function inspectBackup(file, migrationsDir = defaultMigrationsDir()) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(16)
    const n = fs.readSync(fd, head, 0, 16, 0)
    if (n < 16 || head.toString('latin1') !== SQLITE_HEADER) return refuse('NOT_SQLITE')
  } catch {
    return refuse('NOT_SQLITE')
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }

  let db
  try {
    db = openSqlite(file)
    const check = db.prepare('PRAGMA integrity_check').all()
    if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') return refuse('CORRUPT')

    const tables = new Set(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map(r => r.name))
    if (!tables.has('_prisma_migrations') || !CORE_TABLES.every(t => tables.has(t))) return refuse('NOT_TAZRIM')

    const applied = db
      .prepare('SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')
      .all()
      .map(r => r.name)
    const known = new Set(migrationDirs(migrationsDir))
    if (applied.some(m => !known.has(m))) return refuse('TOO_NEW')

    const n = sql => Number(db.prepare(sql).get().n)
    const newest = db.prepare('SELECT MAX(d) AS d FROM (SELECT MAX(date) AS d FROM BankTransaction UNION ALL SELECT MAX(transactionDate) FROM CreditCardTransaction)').get().d
    return {
      ok: true,
      summary: {
        newestTransaction: typeof newest === 'number' ? newest : null,
        accounts: n('SELECT COUNT(*) AS n FROM Account'),
        transactions: n('SELECT COUNT(*) AS n FROM BankTransaction') + n('SELECT COUNT(*) AS n FROM CreditCardTransaction'),
        people: tables.has('Person') ? n('SELECT COUNT(*) AS n FROM Person') : 0,
        lastMigration: applied.at(-1) ?? null,
        behind: [...known].filter(m => !applied.includes(m)).length,
      },
    }
  } catch {
    // Starts like SQLite but doesn't open or read: damaged
    return refuse('CORRUPT')
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

/**
 * A restore the app staged (<data dir>/restore-pending.db) takes the database's place, before
 * migrations run. The old database's -wal and -shm go with it (their changes belong to it, not
 * to the backup). A pending file that no longer passes the check is set aside, nothing is swapped.
 * Returns 'none' | 'applied' | 'rejected'.
 */
export function applyPendingRestore(dbFile, log = console.log) {
  const pending = path.join(path.dirname(dbFile), PENDING_NAME)
  if (!fs.existsSync(pending)) return 'none'
  const result = inspectBackup(pending)
  if (!result.ok) {
    log(`tazrim: the staged restore was refused (${result.code}); keeping the current database`)
    fs.renameSync(pending, `${pending}.rejected`)
    return 'rejected'
  }
  fs.rmSync(`${dbFile}-wal`, { force: true })
  fs.rmSync(`${dbFile}-shm`, { force: true })
  fs.renameSync(pending, dbFile)
  log(`tazrim: restored the database from the staged backup`)
  return 'applied'
}

/**
 * Before migrations: when the image has migrations the database hasn't applied, copy the
 * database to <data dir>/backups/pre-migrate-<last applied>-<time>.db and keep the newest 5.
 * Throws when the copy fails: migrating without it is what this exists to avoid.
 * Returns the copy's path, or null when nothing was pending (a new database included).
 */
export function backUpBeforeMigrate(dbFile, { migrationsDir = defaultMigrationsDir(), now = new Date(), log = console.log } = {}) {
  const applied = appliedMigrations(dbFile)
  if (applied === null) {
    log('tazrim: new database, no safety copy needed')
    return null
  }
  const pending = migrationDirs(migrationsDir).filter(m => !applied.includes(m))
  if (pending.length === 0) return null
  const from = (applied.at(-1) ?? 'none').slice(0, 14)
  const dir = path.join(path.dirname(dbFile), 'backups')
  const dest = path.join(dir, `pre-migrate-${from}-${stamp(now)}.db`)
  snapshot(dbFile, dest)
  prune(dir, 'pre-migrate-')
  log(`tazrim: ${pending.length} migration(s) to apply; safety copy: ${dest}`)
  return dest
}
