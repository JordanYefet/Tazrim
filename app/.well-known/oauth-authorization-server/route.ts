import { NOT_FOUND, fromThisComputer, mcpOn } from '@/lib/ask/gate'
import { authorizationServer } from '@/lib/ask/oauth/metadata'

export const dynamic = 'force-dynamic'

/** GET /.well-known/oauth-authorization-server (RFC 8414), Ask Tazrim (ENG-82) */
export async function GET(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  return Response.json(await authorizationServer())
}
