import { isLocalRequest, isThisComputer } from '@/lib/local-request'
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
