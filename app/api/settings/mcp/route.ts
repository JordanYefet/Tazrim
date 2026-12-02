import { NextResponse } from 'next/server'
import { adminRefusal, fail } from '@/lib/auth/http'
import { issuer } from '@/lib/ask/gate'
import { listConnections, revokeAll } from '@/lib/ask/oauth/store'
import { logged } from '@/lib/log/route'
import { SettingError, getAppSettingsView, setAppSetting } from '@/lib/settings/app-settings'

export const dynamic = 'force-dynamic'

/** GET: the switch, the connection address and the connected apps for Settings → Advanced (ENG-82). Admins only. */
async function handleGET() {
  const notAdmin = await adminRefusal()
  if (notAdmin) return notAdmin
  const [view, connections] = await Promise.all([getAppSettingsView(), listConnections()])
  return NextResponse.json({ enabled: view.mcp.value, locked: view.mcp.locked, address: `${issuer()}/api/mcp`, connections })
}

/** PUT { enabled }: turns the connection on or off. Off forgets every connected app. Admins only. */
async function handlePUT(req: Request) {
  const notAdmin = await adminRefusal()
  if (notAdmin) return notAdmin
  const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null
  if (typeof body?.enabled !== 'boolean') return fail(400, 'בקשה לא תקינה', 'INVALID')
  try {
    await setAppSetting('mcp', body.enabled)
  } catch (e) {
    if (e instanceof SettingError) return fail(e.code === 'LOCKED' ? 409 : 400, e.message, e.code)
    throw e
  }
  if (!body.enabled) await revokeAll()
  return NextResponse.json({ ok: true })
}

export const GET = logged(handleGET)
export const PUT = logged(handlePUT)
