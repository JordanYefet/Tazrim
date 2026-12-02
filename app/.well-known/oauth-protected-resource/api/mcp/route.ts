import { FORBIDDEN, NOT_FOUND, fromThisComputer, mcpOn, originAllowed } from '@/lib/ask/gate'
import { protectedResource } from '@/lib/ask/oauth/metadata'

export const dynamic = 'force-dynamic'

/** The same document at the path-suffixed URL clients try for the /api/mcp resource (RFC 9728 §3.1) */
export async function GET(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  if (!originAllowed(req.headers)) return FORBIDDEN()
  return Response.json(protectedResource())
}
