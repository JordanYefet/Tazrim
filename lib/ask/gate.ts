import { isLocalRequest, isLoopbackHost, isThisComputer } from '@/lib/local-request'
import { localDoorPort } from '@/lib/local-door'
import { isReadOnly } from '@/lib/read-only'
import { getMcpEnabled } from '@/lib/settings/app-settings'

/** Ask Tazrim (MCP) is on: switched on in Settings (or TAZRIM_MCP) and not the read-only demo */
export function mcpOn(): boolean {
  return !isReadOnly() && getMcpEnabled()
}

/**
 * Did the request come from the machine the app runs on? With the "this computer"
 * door configured only the door counts; without it the loopback header checks decide.
 */
export function fromThisComputer(headers: Headers): boolean {
  return localDoorPort() !== null ? isThisComputer(headers) : isLocalRequest(headers)
}

/** The address Claude Code reaches the app at, and the OAuth issuer */
export function issuer(): string {
  return `http://localhost:${process.env.TAZRIM_PORT || process.env.PORT || 3000}`
}

/** What every refused request gets: the feature looks like it is not there */
export function NOT_FOUND(): Response {
  return Response.json({ error: 'Not found' }, { status: 404 })
}

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i

/**
 * DNS-rebinding and cross-site guard: a request that carries an Origin must come from a loopback page,
 * and its Host must name this machine. MCP clients send no Origin; browsers always do.
 */
export function originAllowed(headers: Headers): boolean {
  const host = headers.get('host')
  if (!host || !isLoopbackHost(host)) return false
  const origin = headers.get('origin')
  return origin === null || LOOPBACK_ORIGIN.test(origin)
}

/** Does the request declare a JSON body? (A cross-site form cannot send application/json without a preflight.) */
export function isJsonRequest(headers: Headers): boolean {
  return /^application\/json\s*(;|$)/i.test(headers.get('content-type') ?? '')
}

/** What a body of another content type gets */
export function UNSUPPORTED_MEDIA(): Response {
  return Response.json({ error: 'Send application/json' }, { status: 415 })
}

/** What a refused Origin or Host gets */
export function FORBIDDEN(): Response {
  return Response.json({ error: 'Forbidden' }, { status: 403 })
}
