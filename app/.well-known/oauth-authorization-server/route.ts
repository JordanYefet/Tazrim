import { FORBIDDEN, NOT_FOUND, fromThisComputer, mcpOn, originAllowed } from '@/lib/ask/gate'
import { authorizationServer } from '@/lib/ask/oauth/metadata'

export const dynamic = 'force-dynamic'

/** GET /.well-known/oauth-authorization-server (RFC 8414), Ask Tazrim (ENG-82) */
export async function GET(req: Request) {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  if (!originAllowed(req.headers)) return FORBIDDEN()
  return Response.json(await authorizationServer())
}
