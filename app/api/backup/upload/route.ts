import { NextResponse } from 'next/server'
import { backupUploadRefusal } from '@/lib/backup/guard'
import { stageUpload } from '@/lib/backup'
import { describeError } from '@/lib/log/redact'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/**
 * POST (the file's bytes as the body): restore, step 1. The file is written to disk beside the
 * database and checked there (SQLite header and integrity, Tazrim's tables, no migration from
 * a newer version). Answers { id, summary } to show before the person confirms (POST
 * /api/backup/restore), or 413 / 422 with a reason; the live database is never touched.
 *
 * middleware.ts does not run on this path (it would hold the whole upload in memory), so the
 * read-only, update and admin checks are all here.
 */
async function handlePOST(req: Request) {
  const refused = await backupUploadRefusal(req)
  if (refused) return refused
  try {
    const staged = await stageUpload(req.body, Number(req.headers.get('content-length')) || 0)
    if (!staged.ok) return NextResponse.json({ error: staged.message, code: staged.code }, { status: staged.status })
    return NextResponse.json({ id: staged.id, summary: staged.summary })
  } catch (e) {
    console.error('backup: upload failed', describeError(e))
    return NextResponse.json({ error: 'ההעלאה נכשלה', code: 'UPLOAD_FAILED' }, { status: 500 })
  }
}

export const POST = logged(handlePOST)
