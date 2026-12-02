import { notFound, redirect } from 'next/navigation'
import { isAuthRequired } from '@/lib/auth/config'
import { currentSession } from '@/lib/auth/http'
import { hasOwnPassword } from '@/lib/auth/household'
import { mcpOn } from '@/lib/ask/gate'
import { checkAuthorizeRequest } from '@/lib/ask/oauth/authorize'
import { AuthShell, BrandMark } from '@/components/auth/auth-shell'
import { card } from '@/components/auth/ui'
import { ApproveCard } from '@/components/ask/approve-card'

export const dynamic = 'force-dynamic'

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined)

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <AuthShell>
      <div className={card}>
        <BrandMark />
        <p className="text-center text-sm leading-relaxed text-pretty" role="alert">{children}</p>
      </div>
    </AuthShell>
  )
}

/**
 * /mcp/authorize (ENG-82): an AI app asks to read the household's data. The signed-in person
 * (middleware sends anyone else to /login first) sees which app and approves with their passkey
 * or password. The request is checked here and again by the approve API; nothing is ever
 * redirected to a URI that was not registered for the app.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!mcpOn() || !isAuthRequired()) notFound()
  const q = await searchParams
  const session = await currentSession()
  if (!session) {
    const back = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])))
    redirect(`/login?next=${encodeURIComponent(`/mcp/authorize?${back.toString()}`)}`)
  }

  const check = await checkAuthorizeRequest({
    client_id: one(q.client_id),
    redirect_uri: one(q.redirect_uri),
    state: one(q.state),
    code_challenge: one(q.code_challenge),
    code_challenge_method: one(q.code_challenge_method),
    response_type: one(q.response_type),
  })
  if (!check.ok) return <Notice>הבקשה הזאת לא תקינה. נסו לחבר שוב מהאפליקציה.</Notice>
  if (session.role !== 'admin') return <Notice>רק מנהל/ת יכול/ה לאשר חיבור של עוזר AI.</Notice>

  return (
    <AuthShell>
      <ApproveCard
        clientName={check.clientName}
        hasPassword={await hasOwnPassword(session.personId)}
        request={{
          client_id: check.clientId,
          redirect_uri: check.redirectUri,
          state: check.state ?? undefined,
          code_challenge: check.codeChallenge,
          code_challenge_method: 'S256',
          response_type: 'code',
        }}
      />
    </AuthShell>
  )
}
