import { NextResponse } from 'next/server'
import { currentSession, rpOr400 } from '@/lib/auth/http'
import { confirmOptions } from '@/lib/auth/webauthn'
import { backupRefusal } from '@/lib/backup/guard'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/** POST: a challenge for the signed-in admin's own passkey, to confirm a backup download or a restore. { passkey: null } when they have none (their password confirms instead). */
async function handlePOST(req: Request) {
  const refused = await backupRefusal()
  if (refused) return refused
  const session = await currentSession()
  if (!session) return NextResponse.json({ passkey: null })
  const rp = rpOr400(req)
  if (rp instanceof NextResponse) return rp
  return NextResponse.json({ passkey: await confirmOptions(rp, session.personId) })
}

export const POST = logged(handlePOST)
