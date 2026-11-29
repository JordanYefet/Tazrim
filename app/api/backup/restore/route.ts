import { NextResponse } from 'next/server'
import type { ConfirmProof } from '@/lib/auth/confirm'
import { backupConfirmRefusal } from '@/lib/backup/guard'
import { commitRestore } from '@/lib/backup'
import { describeError } from '@/lib/log/redact'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/**
 * POST { id, password | flowId + response }: restore, step 2, after POST /api/backup/upload.
 * Admins only, identity confirmed right now. Copies the current data to backups/before-restore-*,
 * stages the file, and answers { ok, restart }: 'automatic' (Docker: the server exits a moment
 * later and the restart policy starts it, the entrypoint swaps the file in before migrations)
 * or 'manual' (development: restart the server yourself).
 */
async function handlePOST(req: Request) {
  const body = (await req.json().catch(() => null)) as (ConfirmProof & { id?: unknown }) | null
  const denied = await backupConfirmRefusal(req, body, 'backup')
  if (denied) return denied
  try {
    const done = commitRestore(body?.id)
    if (!done.ok) return NextResponse.json({ error: done.message, code: done.code }, { status: done.status })
    return NextResponse.json({ ok: true, restart: done.restart, safetyCopy: done.safetyCopy })
  } catch (e) {
    console.error('backup: restore failed', describeError(e))
    return NextResponse.json({ error: 'השחזור נכשל. הנתונים הנוכחיים לא השתנו', code: 'RESTORE_FAILED' }, { status: 500 })
  }
}

export const POST = logged(handlePOST)
