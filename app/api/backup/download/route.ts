import { NextResponse } from 'next/server'
import type { ConfirmProof } from '@/lib/auth/confirm'
import { backupConfirmRefusal } from '@/lib/backup/guard'
import { copyPath, copyStream, downloadName, snapshotStream } from '@/lib/backup'
import { fail } from '@/lib/auth/http'
import { describeError } from '@/lib/log/redact'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/**
 * POST { name?, password | flowId + response }: the database file. Without `name`, a fresh
 * consistent snapshot of the live database (tazrim-backup-<date>.db); with it, one of the
 * kept copies (GET /api/backup/copies). Admins only, with the signed-in person's identity
 * confirmed right now (their password or passkey).
 */
async function handlePOST(req: Request) {
  const body = (await req.json().catch(() => null)) as (ConfirmProof & { name?: unknown }) | null
  const denied = await backupConfirmRefusal(req, body, 'backup')
  if (denied) return denied
  try {
    let file: { body: ReadableStream; bytes: number }
    let name: string
    if (body?.name !== undefined) {
      const p = copyPath(body.name)
      if (!p) return fail(404, 'העותק הזה לא נמצא', 'NOT_FOUND')
      file = copyStream(p)
      name = body.name as string
    } else {
      file = snapshotStream()
      name = downloadName()
    }
    return new NextResponse(file.body, {
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Length': String(file.bytes),
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    console.error('backup: download failed', describeError(e))
    return fail(500, 'הגיבוי נכשל', 'BACKUP_FAILED')
  }
}

export const POST = logged(handlePOST)
