// lib/ask/oauth/authorize.ts
// What an authorization request must look like (ENG-82), checked by the approve page and again by the
// approve API, so nothing is ever redirected to a URI that was not registered for the app.
import { getClient } from './store'

export const REDIRECT_MAX = 200
export const REDIRECT_COUNT_MAX = 5
export const STATE_MAX = 500
const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/

/** http on this computer only: 127.0.0.1, localhost or [::1], any port and path; no fragment, no user:pass@ */
export function isLoopbackRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > REDIRECT_MAX || uri.includes('#')) return false
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  if (u.protocol !== 'http:' || u.username || u.password || u.hash) return false
  return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]'
}

export type AuthorizeParams = Partial<Record<'client_id' | 'redirect_uri' | 'state' | 'code_challenge' | 'code_challenge_method' | 'response_type', unknown>>

export type AuthorizeCheck =
  | { ok: true; clientId: string; clientName: string; redirectUri: string; state: string | null; codeChallenge: string }
  | { ok: false }

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

export async function checkAuthorizeRequest(p: AuthorizeParams): Promise<AuthorizeCheck> {
  const clientId = str(p.client_id)
  const redirectUri = str(p.redirect_uri)
  const codeChallenge = str(p.code_challenge)
  const state = str(p.state)
  // An S256 challenge is the base64url of a SHA-256 digest: exactly 43 characters
  if (!clientId || !redirectUri || !codeChallenge || !CODE_CHALLENGE.test(codeChallenge)) return { ok: false }
  if (p.code_challenge_method !== 'S256' || p.response_type !== 'code') return { ok: false }
  if (state !== undefined && state.length > STATE_MAX) return { ok: false }
  if (!isLoopbackRedirect(redirectUri)) return { ok: false }
  const client = await getClient(clientId)
  const registered = client ? registeredRedirect(client.redirectUris, redirectUri) : null
  if (!client || !registered) return { ok: false }
  return { ok: true, clientId, clientName: client.name, redirectUri: registered, state: state ?? null, codeChallenge }
}

/** The same address with its loopback name written one way, so 127.0.0.1, localhost and [::1] compare equal */
function loopbackKey(uri: string): string {
  const u = new URL(uri)
  u.hostname = 'loopback.invalid'
  return u.toString()
}

/**
 * The registered redirect this request names. Exact first; otherwise the one that differs only in the
 * loopback name (Next.js rewrites 127.0.0.1 to localhost inside the sign-in redirect's next= address).
 * The answer always goes to the registered address, never the one in the request.
 */
function registeredRedirect(registered: string[], requested: string): string | null {
  if (registered.includes(requested)) return requested
  const key = loopbackKey(requested)
  return registered.find(r => isLoopbackRedirect(r) && loopbackKey(r) === key) ?? null
}

/** The redirect URI with the answer's parameters added */
export function redirectWith(redirectUri: string, params: Record<string, string | null>): string {
  const u = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v !== null) u.searchParams.set(k, v)
  return u.toString()
}
