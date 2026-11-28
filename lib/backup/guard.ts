import type { NextResponse } from 'next/server'
import { isAuthRequired } from '@/lib/auth/config'
import { adminRefusal, fail } from '@/lib/auth/http'
import { confirmSignedInPerson, type ConfirmProof } from '@/lib/auth/confirm'
import { isLocalRequest } from '@/lib/local-request'
import { isReadOnly, READ_ONLY_MESSAGE } from '@/lib/read-only'
import { isUpdating } from '@/lib/updates/paths'

/** Who may use backup and restore: admins, and not in the read-only demo or while an update runs. Null = allowed. */
export async function backupRefusal(): Promise<NextResponse | null> {
  if (isReadOnly()) return fail(403, READ_ONLY_MESSAGE, 'READ_ONLY')
  if (isUpdating()) return fail(409, 'תזרים מתעדכן עכשיו. נסו שוב אחרי העדכון', 'UPDATING')
  return adminRefusal()
}

/**
 * The upload (restore, step 1): the same, and with the login off (development) only from this machine,
 * like download and restore, so no other device can fill the disk with uploads. Null = allowed.
 */
export async function backupUploadRefusal(req: Request): Promise<NextResponse | null> {
  const refused = await backupRefusal()
  if (refused) return refused
  if (!isAuthRequired() && !isLocalRequest(req.headers)) return fail(403, 'אפשר לגבות ולשחזר רק מהמחשב שעליו האפליקציה רצה', 'NOT_LOCAL')
  return null
}

/**
 * The same, plus the identity check the danger zone uses: with the login on, the signed-in
 * person's own password or passkey (checked here again); with it off (development), only from
 * this machine. Null = allowed.
 */
export async function backupConfirmRefusal(req: Request, body: ConfirmProof | null, action: string): Promise<NextResponse | null> {
  const refused = await backupRefusal()
  if (refused) return refused
  if (isAuthRequired()) return confirmSignedInPerson(req, body, action)
  if (!isLocalRequest(req.headers)) return fail(403, 'אפשר לגבות ולשחזר רק מהמחשב שעליו האפליקציה רצה', 'NOT_LOCAL')
  return null
}
