import { allow } from '@/lib/auth/http'
import { FORBIDDEN, NOT_FOUND, fromThisComputer, originAllowed, mcpOn } from '@/lib/ask/gate'
import { REDIRECT_COUNT_MAX, isLoopbackRedirect } from '@/lib/ask/oauth/authorize'
import { getClient, registerClient } from '@/lib/ask/oauth/store'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

const BODY_MAX = 4096

const bad = (error: string, description: string, status = 400) =>
  Response.json({ error, error_description: description }, { status })

/** POST /api/mcp/oauth/register: dynamic client registration (RFC 7591), loopback redirects only (ENG-82) */
async function handlePOST(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  if (!originAllowed(req.headers)) return FORBIDDEN()
  if (!allow(req, 'mcp-register', 10)) return bad('temporarily_unavailable', 'Too many registrations. Try again in a few minutes.', 429)

  const text = await req.text().catch(() => '')
  if (text.length > BODY_MAX) return bad('invalid_client_metadata', 'The request is too large.')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return bad('invalid_client_metadata', 'The body must be JSON.')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('invalid_client_metadata', 'The body must be a JSON object.')
  const { client_name, redirect_uris } = body as { client_name?: unknown; redirect_uris?: unknown }

  if (!Array.isArray(redirect_uris) || redirect_uris.length === 0 || redirect_uris.length > REDIRECT_COUNT_MAX) {
    return bad('invalid_redirect_uri', `Send 1 to ${REDIRECT_COUNT_MAX} redirect_uris.`)
  }
  if (!redirect_uris.every(isLoopbackRedirect)) {
    return bad('invalid_redirect_uri', 'Redirect URIs must be http://127.0.0.1, http://localhost or http://[::1] (at most 200 characters, no fragment).')
  }
  const uris = redirect_uris as string[]
  const { clientId } = await registerClient(typeof client_name === 'string' ? client_name : '', uris)
  const stored = await getClient(clientId)
  return Response.json(
    {
      client_id: clientId,
      client_name: stored?.name ?? 'App',
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    { status: 201 }
  )
}

export const POST = logged(handlePOST)
