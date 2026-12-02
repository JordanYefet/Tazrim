/**
 * POST /api/mcp (ENG-82): Ask Tazrim over MCP Streamable HTTP, stateless. Checks in order: the
 * feature is on, the request came through the "this computer" door (both answer 404, as if the
 * route did not exist), the bearer token (when sign-in is on), the rate limit. One debug-log line
 * per request with the JSON-RPC method and tool name (read only after the token check, and only when
 * they are plain names); arguments and results are never logged.
 */
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { isAuthRequired } from '@/lib/auth/config'
import { rateLimit } from '@/lib/auth/rate-limit'
import { FORBIDDEN, NOT_FOUND, fromThisComputer, issuer, mcpOn, originAllowed } from '@/lib/ask/gate'
import { verifyAccess } from '@/lib/ask/oauth/store'
import { createAskServer } from '@/lib/ask/mcp-server'
import { log } from '@/lib/log/logger'

export const dynamic = 'force-dynamic'

const LIMIT = 120
const WINDOW_MS = 60_000

const BODY_LOG_MAX = 64 * 1024
const CLEAN_NAME = /^[\w/]{1,40}$/
const clean = (v: unknown): string | undefined => (typeof v === 'string' && CLEAN_NAME.test(v) ? v : undefined)

/**
 * The JSON-RPC method (and tool name) of the request, from a clone of its body, for the debug log only.
 * Called after the token check; a body announced as over 64 KB is not read. Anything not a plain name is 'unknown'.
 */
async function describe(req: Request): Promise<{ method: string; tool?: string }> {
  try {
    if (Number(req.headers.get('content-length') ?? 0) > BODY_LOG_MAX) return { method: 'unknown' }
    const body = await req.clone().json()
    const first = Array.isArray(body) ? body[0] : body
    const method = clean(first?.method) ?? 'unknown'
    const tool = method === 'tools/call' ? (clean(first?.params?.name) ?? 'unknown') : undefined
    return { method, tool }
  } catch {
    return { method: 'unknown' }
  }
}

function unauthorized(): Response {
  return Response.json(
    { error: 'unauthorized' },
    { status: 401, headers: { 'WWW-Authenticate': `Bearer resource_metadata="${issuer()}/.well-known/oauth-protected-resource/api/mcp"` } }
  )
}

async function handle(req: Request, httpMethod: 'POST' | 'GET' | 'DELETE'): Promise<Response> {
  if (!mcpOn() || !fromThisComputer(req.headers)) return NOT_FOUND()
  if (!originAllowed(req.headers)) return FORBIDDEN()
  const started = Date.now()
  let rpc: { method: string; tool?: string } = { method: httpMethod === 'POST' ? 'unknown' : httpMethod.toLowerCase() }
  const route = `${httpMethod} /api/mcp`
  const done = (res: Response) => {
    const ms = Date.now() - started
    const what = rpc.tool ? `${rpc.method} ${rpc.tool}` : rpc.method
    log.info('mcp', `${route} ${what} → ${res.status} · ${ms}ms`, { route, method: rpc.method, ...(rpc.tool ? { tool: rpc.tool } : {}), status: res.status, ms })
    return res
  }

  let connectionId: string | undefined
  if (isAuthRequired()) {
    const header = req.headers.get('authorization') ?? ''
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1]
    const who = token ? await verifyAccess(token) : null
    if (!who) return done(unauthorized())
    connectionId = who.connectionId
  }
  if (httpMethod === 'POST') rpc = await describe(req)
  if (!rateLimit(`mcp:${connectionId ?? 'local'}`, LIMIT, WINDOW_MS)) {
    return done(Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': '60' } }))
  }
  if (httpMethod !== 'POST') {
    return done(Response.json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } }))
  }

  const server = createAskServer()
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return done(await transport.handleRequest(req))
}

export const POST = (req: Request) => handle(req, 'POST')
export const GET = (req: Request) => handle(req, 'GET')
export const DELETE = (req: Request) => handle(req, 'DELETE')
