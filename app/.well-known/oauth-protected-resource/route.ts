import { NOT_FOUND, fromThisComputer, mcpOn } from '@/lib/ask/gate'
import { protectedResource } from '@/lib/ask/oauth/metadata'

export const dynamic = 'force-dynamic'

/** GET /.well-known/oauth-protected-resource (RFC 9728), Ask Tazrim (ENG-82) */
export async function GET(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  return Response.json(protectedResource())
}
