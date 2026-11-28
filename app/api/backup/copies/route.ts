import { NextResponse } from 'next/server'
import { backupRefusal } from '@/lib/backup/guard'
import { listCopies } from '@/lib/backup'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/** GET: the automatic copies kept on the server (before migrations, before a restore, before an update), newest first. Admins only. */
async function handleGET() {
  const refused = await backupRefusal()
  if (refused) return refused
  return NextResponse.json({ copies: listCopies() })
}

export const GET = logged(handleGET)
