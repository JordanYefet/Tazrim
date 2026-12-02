'use client'

import { useEffect, useState } from 'react'
import { CircleAlert, KeyRound } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { inputClass } from '@/components/accounts/add-account-form'
import { BrandMark } from '@/components/auth/auth-shell'
import { answerChallenge, passkeyBlocker } from '@/components/auth/passkey-client'
import { card, errorText, ghostButton, primaryButton } from '@/components/auth/ui'

type Request = {
  client_id: string
  redirect_uri: string
  state?: string
  code_challenge: string
  code_challenge_method: 'S256'
  response_type: 'code'
}

/** The app's redirect URI with the answer's parameters added */
function backTo(uri: string, params: Record<string, string | undefined>): string {
  const u = new URL(uri)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v)
  return u.toString()
}

/**
 * Approve an AI app's connection (ENG-82): which app asks, what it can read, and the person's passkey
 * or password to confirm. Same card as the sign-in page; cancel sends the app `access_denied`.
 */
export function ApproveCard({ clientName, request, hasPassword }: { clientName: string; request: Request; hasPassword: boolean }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocker, setBlocker] = useState<string | null>(null)
  useEffect(() => setBlocker(passkeyBlocker()), [])

  async function approve(withPassword: boolean) {
    setBusy(true)
    setError(null)
    try {
      let proof: object
      if (withPassword) {
        proof = { password }
      } else {
        const res = await fetch('/api/mcp/oauth/options', { method: 'POST' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? 'משהו השתבש. נסו שוב')
        if (!data.passkey) throw new Error('אין לך מפתח. אשרו עם הסיסמה שלך')
        proof = { flowId: data.passkey.flowId, response: await answerChallenge(data.passkey.options) }
      }
      const res = await fetch('/api/mcp/oauth/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, ...proof }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'משהו השתבש. נסו שוב')
      window.location.assign(data.redirect)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  function cancel() {
    window.location.assign(backTo(request.redirect_uri, { error: 'access_denied', state: request.state }))
  }

  return (
    <div className={card}>
      <BrandMark />
      <div className="space-y-2">
        <h2 className="text-xl font-bold">לאשר חיבור?</h2>
        <p className="text-sm leading-relaxed text-pretty">
          האפליקציה <bdi className="font-bold">{clientName}</bdi> מבקשת לקרוא את הנתונים של תזרים: חשבונות, סכומים, קטגוריות ותנועות. קריאה בלבד: היא לא יכולה לשנות שום דבר, ולא רואה סיסמאות, את הכספת או מספרי חשבון.
        </p>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground text-pretty">
          החיבור יופיע בהגדרות ← מתקדם, ואפשר להסיר אותו שם בכל רגע.
        </p>
      </div>

      <div className="space-y-3">
        {blocker && <p className="text-center text-sm text-muted-foreground text-pretty">{blocker}</p>}
        <button type="button" onClick={() => approve(false)} disabled={busy || !!blocker} className={primaryButton}>
          <KeyRound className="h-5 w-5" aria-hidden />
          אישור עם מפתח
        </button>
      </div>

      {hasPassword && (
        <form onSubmit={e => { e.preventDefault(); approve(true) }} className="space-y-3 border-t pt-4" aria-label="אישור עם סיסמה">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">או הסיסמה שלך</span>
            <input
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              disabled={busy}
              aria-invalid={!!error || undefined}
              className={cn(inputClass, error && 'border-destructive')}
            />
          </label>
          <button type="submit" disabled={busy || !password} className={ghostButton}>אישור עם סיסמה</button>
        </form>
      )}

      {error && (
        <p className={cn(errorText, 'flex items-center gap-1.5')} role="alert">
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <button type="button" onClick={cancel} disabled={busy} className={ghostButton}>ביטול</button>
    </div>
  )
}
