/**
 * Read-only mode, for the public demo: TAZRIM_READ_ONLY=1.
 *
 * The app looks and behaves as usual, but nothing is saved: middleware.ts
 * refuses every write to the API (the lock), and components/layout/read-only-guard.tsx
 * stops those requests in the browser first, so a save never looks as if it
 * worked, and explains why.
 */

export const READ_ONLY_MESSAGE = 'זהו דמו לקריאה בלבד: שינויים לא נשמרים'

/** POST routes that save nothing (they parse or compute), so forms work up to their save */
// Privacy mode (ENG-127) is a cookie for this browser only, so the demo can hide its amounts too;
// so are the accessibility options (ENG-128: the route only sets a cookie when nothing can be stored)
const READ_ONLY_POSTS = new Set(['/api/upload/preview', '/api/recurring/manual/preview', '/api/privacy', '/api/preferences/accessibility'])

/**
 * Refused in the demo though it saves nothing: it carries a file from the visitor's device.
 * The upload page shows a made-up file there instead (GET /api/upload/sample).
 */
const READ_ONLY_NO_FILES = new Set(['/api/upload/preview'])

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Thrown in the browser in place of a write's response (components/layout/read-only-guard.tsx) */
export class ReadOnlyError extends Error {
  constructor() {
    super(READ_ONLY_MESSAGE)
    this.name = 'ReadOnlyError'
  }
}

/** The save was stopped by read-only mode, whose notice already says so: not a failure to show as well */
export const isReadOnlyError = (e: unknown): e is ReadOnlyError => e instanceof ReadOnlyError

export function isReadOnly(): boolean {
  const v = process.env.TAZRIM_READ_ONLY
  return v === '1' || v === 'true'
}

const trimSlash = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname)

/** Would this request change data? (an API write that isn't one of the read-only previews) */
export function isWriteBlocked(method: string, pathname: string): boolean {
  if (READ_METHODS.has(method.toUpperCase())) return false
  const path = trimSlash(pathname)
  if (path !== '/api' && !path.startsWith('/api/')) return false
  return !READ_ONLY_POSTS.has(path)
}

/** What read-only mode refuses: every write, and any file from the visitor's device */
export function isBlockedInReadOnly(method: string, pathname: string): boolean {
  if (isWriteBlocked(method, pathname)) return true
  return !READ_METHODS.has(method.toUpperCase()) && READ_ONLY_NO_FILES.has(trimSlash(pathname))
}

export const UPDATING_MESSAGE = 'תזרים מתעדכן עכשיו. שינויים יישמרו אחרי העדכון.'

/** While an update runs (lib/updates/paths.ts flag): every write is paused except the update routes themselves */
export function isWriteBlockedWhileUpdating(method: string, pathname: string): boolean {
  const path = trimSlash(pathname)
  if (path === '/api/updates' || path.startsWith('/api/updates/')) return false
  // Ask Tazrim (ENG-82): tool calls are reads (only the Mcp tables' bookkeeping is written), and the token exchange keeps apps connected
  if (path === '/api/mcp' || path === '/api/mcp/oauth/token') return false
  return isWriteBlocked(method, pathname)
}
