import { NextResponse } from 'next/server'
import { isAuthRequired } from '@/lib/auth/config'
import { confirmSignedInPerson, type ConfirmProof } from '@/lib/auth/confirm'
import { adminOr403, currentSession, fail } from '@/lib/auth/http'
import { NOT_FOUND, UNSUPPORTED_MEDIA, isJsonRequest, mcpOn } from '@/lib/ask/gate'
import { checkAuthorizeRequest, redirectWith, type AuthorizeParams } from '@/lib/ask/oauth/authorize'
import { createCode } from '@/lib/ask/oauth/store'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

const BODY_MAX = 16 * 1024

/**
 * POST: the signed-in admin approves a connection with their passkey or password (ENG-82).
 * Body: the authorization request (client_id, redirect_uri, state, code_challenge,
 * code_challenge_method, response_type) plus { flowId, response } or { password }.
 * Answers { redirect } for the browser to go to.
 */
async function handlePOST(req: Request) {
  if (!mcpOn() || !isAuthRequired()) return NOT_FOUND()
  if (!isJsonRequest(req.headers)) return UNSUPPORTED_MEDIA()
  const session = await currentSession()
  if (!session) return fail(401, 'צריך להתחבר מחדש', 'SIGNED_OUT')
  const notAdmin = adminOr403(session)
  if (notAdmin) return notAdmin

  const text = await req.text().catch(() => '')
  let body: (AuthorizeParams & ConfirmProof) | null = null
  try {
    const parsed: unknown = text.length <= BODY_MAX ? JSON.parse(text) : null
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as AuthorizeParams & ConfirmProof
  } catch {
    // handled below
  }
  if (!body) return fail(400, 'הבקשה הזאת לא תקינה. נסו לחבר שוב מהאפליקציה.', 'BAD_REQUEST')

  const check = await checkAuthorizeRequest(body)
  if (!check.ok) return fail(400, 'הבקשה הזאת לא תקינה. נסו לחבר שוב מהאפליקציה.', 'BAD_REQUEST')

  const denied: NextResponse | null = await confirmSignedInPerson(req, body, 'mcp-approve')
  if (denied) return denied

  const code = await createCode({ clientId: check.clientId, personId: session.personId, redirectUri: check.redirectUri, codeChallenge: check.codeChallenge })
  return NextResponse.json({ redirect: redirectWith(check.redirectUri, { code, state: check.state }) })
}

export const POST = logged(handlePOST)
