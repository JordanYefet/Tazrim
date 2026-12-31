import { NextResponse, type NextRequest } from 'next/server'
import { READ_ONLY_MESSAGE, UPDATING_MESSAGE, isBlockedInReadOnly, isReadOnly, isWriteBlockedWhileUpdating } from '@/lib/read-only'
import { isUpdating } from '@/lib/updates/paths'
import { BARE_HEADER, SESSION_COOKIE, isAuthRequired, isBarePath, isPublicPath } from '@/lib/auth/config'

/**
 * Two gates, before any page or route runs:
 *   - read-only mode (lib/read-only.ts): every write to the API is refused, and
 *     any uploaded file; writes also wait while an update runs (ENG-98);
 *   - login (ENG-89, lib/auth): with no valid session, pages redirect to
 *     /login and API calls answer 401. A revoked device's session is gone
 *     from the database, so its next request lands here.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl
  if (isReadOnly() && isBlockedInReadOnly(req.method, pathname)) {
    return NextResponse.json({ error: READ_ONLY_MESSAGE, readOnly: true }, { status: 403 })
  }
  // While an update runs (ENG-98) writes wait; the page itself keeps loading
  if (isUpdating() && isWriteBlockedWhileUpdating(req.method, pathname)) {
    return NextResponse.json({ error: UPDATING_MESSAGE, updating: true }, { status: 403 })
  }

  // The sign-in pages render without the app's sidebar and header (app/layout.tsx)
  const bare = isBarePath(pathname.replace(/\/+$/, '') || '/')
  const next = () => {
    if (!bare) return NextResponse.next()
    const headers = new Headers(req.headers)
    headers.set(BARE_HEADER, '1')
    return NextResponse.next({ request: { headers } })
  }

  if (!isAuthRequired() || isPublicPath(pathname)) return next()

  // Loaded only here: it brings Prisma, which the read-only demo's middleware
  // must not load (on Vercel the middleware is bundled without the demo database)
  const { readSession } = await import('@/lib/auth/session')
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value).catch(() => null)
  if (session) return next()

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'צריך להתחבר', code: 'SIGNED_OUT' }, { status: 401 })
  }
  const login = req.nextUrl.clone()
  login.pathname = '/login'
  login.search = ''
  const back = pathname + req.nextUrl.search
  if (back !== '/') login.searchParams.set('next', back)
  const res = NextResponse.redirect(login)
  // A stale cookie (revoked, idle) is dropped so the browser stops sending it
  if (req.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE)
  return res
}

export const config = {
  // Everything but Next's static files and the backup upload (that route makes every check itself:
  // a body passing through here is held in memory, a backup is hundreds of MB); lib/auth/config.ts decides what stays public
  matcher: '/((?!_next/static|_next/image|api/backup/upload).*)',
  // Node, so TAZRIM_READ_ONLY and TAZRIM_AUTH are read when the server runs, and Prisma checks the session
  runtime: 'nodejs',
}
