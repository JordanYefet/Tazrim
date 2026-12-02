import { NextResponse } from 'next/server'
import { adminRefusal, fail } from '@/lib/auth/http'
import { revokeConnection } from '@/lib/ask/oauth/store'
import { logged } from '@/lib/log/route'

export const dynamic = 'force-dynamic'

/** DELETE: removes one connected app; its access stops at once. Admins only. */
async function handleDELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const notAdmin = await adminRefusal()
  if (notAdmin) return notAdmin
  const { id } = await params
  if (!(await revokeConnection(id))) return fail(404, 'האפליקציה לא נמצאה', 'NOT_FOUND')
  return NextResponse.json({ ok: true })
}

export const DELETE = logged(handleDELETE)
