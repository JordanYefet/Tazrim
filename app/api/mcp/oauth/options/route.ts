import { NextResponse } from 'next/server'
import { isAuthRequired } from '@/lib/auth/config'
import { adminOr403, currentSession, fail, rpOr400 } from '@/lib/auth/http'
import { confirmOptions } from '@/lib/auth/webauthn'
import { NOT_FOUND, UNSUPPORTED_MEDIA, isJsonRequest, mcpOn } from '@/lib/ask/gate'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/**
 * POST: a challenge for the signed-in admin's own passkey, to approve a connection (ENG-82).
 * { passkey: null } when they have none (their password confirms instead).
 */
async function handlePOST(req: Request) {
  if (!mcpOn() || !isAuthRequired()) return NOT_FOUND()
  if (!isJsonRequest(req.headers)) return UNSUPPORTED_MEDIA()
  const session = await currentSession()
  if (!session) return fail(401, 'צריך להתחבר מחדש', 'SIGNED_OUT')
  const notAdmin = adminOr403(session)
  if (notAdmin) return notAdmin
  const rp = rpOr400(req)
  if (rp instanceof NextResponse) return rp
  return NextResponse.json({ passkey: await confirmOptions(rp, session.personId) })
}

export const POST = logged(handlePOST)
