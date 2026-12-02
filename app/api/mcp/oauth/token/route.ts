import { allow } from '@/lib/auth/http'
import { FORBIDDEN, NOT_FOUND, fromThisComputer, originAllowed, issuer, mcpOn } from '@/lib/ask/gate'
import { exchangeCode, getClient, refresh, type Tokens } from '@/lib/ask/oauth/store'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

const BODY_MAX = 8192
const NO_STORE = { 'cache-control': 'no-store', pragma: 'no-cache' }

const oauthError = (error: string, description: string, status = 400) =>
  Response.json({ error, error_description: description }, { status, headers: NO_STORE })

const tokenBody = (t: Tokens) =>
  Response.json({ access_token: t.accessToken, token_type: 'Bearer', expires_in: t.expiresIn, refresh_token: t.refreshToken }, { headers: NO_STORE })

/** The request's parameters, from a form (the standard) or JSON; only strings count */
async function params(req: Request): Promise<Record<string, string> | null> {
  const text = await req.text().catch(() => '')
  if (text.length > BODY_MAX) return null
  const out: Record<string, string> = {}
  if ((req.headers.get('content-type') ?? '').includes('json')) {
    try {
      const json: unknown = JSON.parse(text)
      if (!json || typeof json !== 'object' || Array.isArray(json)) return null
      for (const [k, v] of Object.entries(json)) if (typeof v === 'string') out[k] = v
    } catch {
      return null
    }
    return out
  }
  for (const [k, v] of new URLSearchParams(text)) out[k] = v
  return out
}

/** POST /api/mcp/oauth/token: code and refresh grants for public clients (OAuth 2.1, PKCE S256) (ENG-82) */
async function handlePOST(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  if (!originAllowed(req.headers)) return FORBIDDEN()
  if (!allow(req, 'mcp-token', 30)) return oauthError('invalid_request', 'Too many requests. Try again in a few minutes.', 429)
  const p = await params(req)
  if (!p) return oauthError('invalid_request', 'The body could not be read.')

  if (p.resource !== undefined && p.resource !== `${issuer()}/api/mcp`) return oauthError('invalid_target', 'Unknown resource.')
  if (p.grant_type !== 'authorization_code' && p.grant_type !== 'refresh_token') {
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.')
  }
  const clientId = p.client_id
  if (!clientId) return oauthError('invalid_request', 'client_id is required.')

  if (p.grant_type === 'authorization_code') {
    if (!p.code || !p.redirect_uri || !p.code_verifier) return oauthError('invalid_request', 'code, redirect_uri and code_verifier are required.')
    if (!(await getClient(clientId))) return oauthError('invalid_client', 'Unknown client.')
    const tokens = await exchangeCode({ code: p.code, clientId, redirectUri: p.redirect_uri, codeVerifier: p.code_verifier })
    return tokens ? tokenBody(tokens) : oauthError('invalid_grant', 'The code is not valid.')
  }

  if (!p.refresh_token) return oauthError('invalid_request', 'refresh_token is required.')
  if (!(await getClient(clientId))) return oauthError('invalid_client', 'Unknown client.')
  const tokens = await refresh({ refreshToken: p.refresh_token, clientId })
  return tokens ? tokenBody(tokens) : oauthError('invalid_grant', 'The refresh token is not valid.')
}

export const POST = logged(handlePOST)
