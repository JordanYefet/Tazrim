/**
 * Backup and restore from Settings (ENG-95). The SQLite work (snapshot, checks, retention) is
 * scripts/backup-lib.mjs, shared with the start-up scripts; this is what the API routes use.
 *
 * Restore never swaps the database under the running server: it stages the checked file as
 * <data dir>/restore-pending.db and the process exits; in Docker the restart policy brings it
 * back and docker/entrypoint.sh swaps the file in before migrations
 * (scripts/apply-pending-restore.mjs). In development nothing restarts the server: the person
 * restarts `npm run dev`, whose predev step does the same swap.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { dataDir } from '@/lib/updates/paths'
import { databaseFile, inspectBackup, PENDING_NAME, prune, snapshot, stamp, type Inspection } from '@/scripts/backup-lib.mjs'

/** The biggest backup the upload takes */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024

const backupsDir = () => path.join(dataDir(), 'backups')
const uploadsDir = () => path.join(dataDir(), 'restore-upload')
const pad = (n: number) => String(n).padStart(2, '0')

/** tazrim-backup-2026-11-28-0930.db, in the app's time zone (it is the process's) */
export function downloadName(now = new Date()): string {
  return `tazrim-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.db`
}

export type CopyKind = 'pre-migrate' | 'before-restore' | 'pre-update'
export interface Copy {
  name: string
  kind: CopyKind
  /** Epoch ms the copy was made */
  at: number
  bytes: number
}

const COPY_NAME = /^(pre-migrate|before-restore|pre-update)-[A-Za-z0-9._-]+\.db$/

/** The automatic copies kept in <data dir>/backups, newest first */
export function listCopies(): Copy[] {
  const dir = backupsDir()
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter(n => COPY_NAME.test(n))
    .map(name => {
      const st = fs.statSync(path.join(dir, name))
      return { name, kind: COPY_NAME.exec(name)![1] as CopyKind, at: st.mtimeMs, bytes: st.size }
    })
    .sort((a, b) => b.at - a.at)
}

/** A kept copy's path, or null for a name that isn't one (no path tricks) */
export function copyPath(name: unknown): string | null {
  if (typeof name !== 'string' || !COPY_NAME.test(name)) return null
  const file = path.join(backupsDir(), name)
  return fs.existsSync(file) ? file : null
}

/** A file that is removed once its stream ends or is dropped */
function streamAndDelete(file: string, remove: boolean): ReadableStream {
  const stream = fs.createReadStream(file)
  if (remove) stream.once('close', () => fs.rmSync(file, { force: true }))
  return Readable.toWeb(stream) as unknown as ReadableStream
}

/** A consistent snapshot of the live database (VACUUM INTO, safe while the app writes), as a stream that deletes its temp file when done */
export function snapshotStream(): { body: ReadableStream; bytes: number } {
  const tmp = path.join(dataDir(), `.download-${randomBytes(6).toString('hex')}.db`)
  snapshot(databaseFile(), tmp)
  return { body: streamAndDelete(tmp, true), bytes: fs.statSync(tmp).size }
}

export function copyStream(file: string): { body: ReadableStream; bytes: number } {
  return { body: streamAndDelete(file, false), bytes: fs.statSync(file).size }
}

/** Uploads left behind (a page closed before confirming) go after an hour */
function sweepUploads(now = Date.now()) {
  const dir = uploadsDir()
  if (!fs.existsSync(dir)) return
  for (const n of fs.readdirSync(dir)) {
    const f = path.join(dir, n)
    if (now - fs.statSync(f).mtimeMs > 60 * 60 * 1000) fs.rmSync(f, { force: true })
  }
}

export type Staged = { ok: true; id: string; summary: Extract<Inspection, { ok: true }>['summary'] } | { ok: false; status: number; code: string; message: string }

/**
 * Takes the uploaded file onto disk (never into memory) next to the database, then checks it
 * there. The live database is not touched. A refused file is deleted.
 */
export async function stageUpload(body: ReadableStream | null, declaredBytes: number): Promise<Staged> {
  if (!body) return { ok: false, status: 400, code: 'NO_FILE', message: 'לא נשלח קובץ' }
  if (declaredBytes > MAX_UPLOAD_BYTES) return TOO_BIG
  sweepUploads()
  const id = randomBytes(12).toString('hex')
  fs.mkdirSync(uploadsDir(), { recursive: true })
  const file = path.join(uploadsDir(), `${id}.db`)
  let seen = 0
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      seen += chunk.length
      cb(seen > MAX_UPLOAD_BYTES ? new Error('TOO_BIG') : null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(body as never), limit, fs.createWriteStream(file))
  } catch (e) {
    fs.rmSync(file, { force: true })
    return e instanceof Error && e.message === 'TOO_BIG' ? TOO_BIG : { ok: false, status: 400, code: 'UPLOAD_FAILED', message: 'ההעלאה נכשלה' }
  }
  const result = inspectBackup(file)
  if (!result.ok) {
    fs.rmSync(file, { force: true })
    return { ok: false, status: 422, code: result.code, message: result.message }
  }
  return { ok: true, id, summary: result.summary }
}

const TOO_BIG: Staged = { ok: false, status: 413, code: 'TOO_BIG', message: `הקובץ גדול מדי (עד ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)` }

export type Committed = { ok: true; restart: 'automatic' | 'manual'; safetyCopy: string } | { ok: false; status: number; code: string; message: string }

/**
 * Restores the staged file `id`: the current data is copied to backups/before-restore-<time>.db
 * (newest 5 kept), the file is staged as restore-pending.db, and, in Docker, the process exits
 * shortly after answering so the restart policy starts it again.
 */
export function commitRestore(id: unknown, now = new Date()): Committed {
  if (typeof id !== 'string' || !/^[0-9a-f]{24}$/.test(id)) return { ok: false, status: 400, code: 'BAD_ID', message: 'הקובץ לא נמצא. בחרו אותו שוב' }
  const file = path.join(uploadsDir(), `${id}.db`)
  if (!fs.existsSync(file)) return { ok: false, status: 404, code: 'GONE', message: 'הקובץ לא נמצא. בחרו אותו שוב' }
  const again = inspectBackup(file)
  if (!again.ok) {
    fs.rmSync(file, { force: true })
    return { ok: false, status: 422, code: again.code, message: again.message }
  }
  const safety = path.join(backupsDir(), `before-restore-${stamp(now)}.db`)
  try {
    snapshot(databaseFile(), safety)
  } catch {
    return { ok: false, status: 500, code: 'SAFETY_COPY_FAILED', message: 'לא הצלחנו לשמור עותק של הנתונים הנוכחיים, אז לא שחזרנו. לא השתנה דבר' }
  }
  prune(backupsDir(), 'before-restore-')
  fs.renameSync(file, path.join(dataDir(), PENDING_NAME))
  const inDocker = process.env.TAZRIM_IN_DOCKER === '1'
  if (inDocker) setTimeout(() => process.exit(0), 1500).unref()
  return { ok: true, restart: inDocker ? 'automatic' : 'manual', safetyCopy: path.basename(safety) }
}
