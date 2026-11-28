'use client'

import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { inputClass } from '@/components/accounts/add-account-form'
import { answerChallenge } from '@/components/auth/passkey-client'
import type { Copy, CopyKind } from '@/lib/backup'
import type { BackupSummary } from '@/scripts/backup-lib.mjs'

const KIND: Record<CopyKind, string> = {
  'pre-migrate': 'לפני עדכון מבנה הנתונים',
  'before-restore': 'לפני שחזור',
  'pre-update': 'לפני עדכון גרסה',
}

const BUTTON =
  'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-[var(--elevation-1)] transition-[background-color,transform] duration-quick ease-ui hover:bg-primary/90 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

const when = (ms: number) => new Date(ms).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' })
const day = (ms: number) => new Date(ms).toLocaleDateString('he-IL', { dateStyle: 'long' })
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

type Target = { kind: 'fresh' } | { kind: 'copy'; name: string } | { kind: 'restore'; id: string; summary: BackupSummary }
type Restarting = 'automatic' | 'manual'

/**
 * Settings → Backup and restore (ENG-95). Every download and the restore confirm with the
 * signed-in person's own password or passkey, as the danger zone does; the server checks again.
 * The layout never changes with the state: buttons and lines stay where they are.
 */
export function BackupSettings({ confirmIdentity, hasPassword, initialCopies }: { confirmIdentity: boolean; hasPassword: boolean; initialCopies: Copy[] }) {
  const [target, setTarget] = useState<Target | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const [restarting, setRestarting] = useState<Restarting | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  function close() {
    if (busy) return
    setTarget(null)
    setPassword('')
    setError(null)
  }

  async function proof(): Promise<object> {
    if (!confirmIdentity) return {}
    if (password) return { password }
    const res = await fetch('/api/backup/options', { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error ?? 'האישור נכשל')
    if (!data.passkey) throw new Error('אין לך מפתח. הקלידו את הסיסמה שלך כדי לאשר')
    return { flowId: data.passkey.flowId, response: await answerChallenge(data.passkey.options) }
  }

  async function pick(file: File | undefined) {
    if (!file) return
    setChecking(true)
    setPickError(null)
    try {
      const res = await fetch('/api/backup/upload', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'הבדיקה נכשלה')
      setTarget({ kind: 'restore', id: body.id, summary: body.summary })
    } catch (e) {
      setPickError(e instanceof Error && e.message ? e.message : 'הבדיקה נכשלה')
    } finally {
      setChecking(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function confirm() {
    if (!target || busy) return
    setBusy(true)
    setError(null)
    try {
      const auth = await proof()
      if (target.kind === 'restore') {
        const res = await fetch('/api/backup/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: target.id, ...auth }),
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error ?? 'השחזור נכשל')
        setTarget(null)
        setRestarting(body.restart === 'automatic' ? 'automatic' : 'manual')
        if (body.restart === 'automatic') waitForServer()
        return
      }
      const res = await fetch('/api/backup/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(target.kind === 'copy' ? { name: target.name } : {}), ...auth }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'ההורדה נכשלה')
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'tazrim-backup.db'
      const url = URL.createObjectURL(await res.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: name })
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setTarget(null)
      setPassword('')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'הפעולה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  /** The server exits a moment after answering: wait for it to go down and come back, then reload */
  function waitForServer() {
    const poll = () =>
      fetch('/api/health', { cache: 'no-store' })
        .then(r => (r.ok ? window.location.assign('/') : setTimeout(poll, 1500)))
        .catch(() => setTimeout(poll, 1500))
    setTimeout(poll, 4000)
  }

  const restoring = target?.kind === 'restore'
  const identity = confirmIdentity && (
    <div className="space-y-1.5">
      {hasPassword ? (
        <>
          <label htmlFor="backup-password" className="text-sm font-medium">הסיסמה שלך</label>
          <input
            id="backup-password"
            type="password"
            className={inputClass}
            value={password}
            onChange={e => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">או השאירו ריק ואשרו עם Face ID, Touch ID או קוד המכשיר.</p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">אחרי הלחיצה תתבקשו לאשר עם Face ID, Touch ID או קוד המכשיר.</p>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex flex-col justify-between gap-4 rounded-2xl surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">הורדת גיבוי</h2>
            <p className="text-sm text-muted-foreground text-pretty">קובץ אחד עם כל הנתונים, בדיוק כמו ברגע ההורדה.</p>
            <p className="text-sm text-muted-foreground text-pretty">
              פרטי הכניסה לבנקים נשארים מוצפנים בתוך הקובץ. ועדיין, שמרו אותו במקום פרטי, כמו את הנתונים עצמם.
            </p>
          </div>
          <button type="button" className={BUTTON} onClick={() => setTarget({ kind: 'fresh' })}>
            <Download className="h-4 w-4" aria-hidden />
            הורדת גיבוי
          </button>
        </section>

        <section className="flex flex-col justify-between gap-4 rounded-2xl surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">שחזור מגיבוי</h2>
            <p className="text-sm text-muted-foreground text-pretty">בוחרים קובץ גיבוי, בודקים מה בתוכו, ורק אז מאשרים. הקובץ נבדק לפני שמשהו משתנה.</p>
            <p role="status" className={`min-h-5 text-sm ${pickError ? 'text-destructive' : 'text-muted-foreground'}`}>
              {checking ? 'בודק את הקובץ…' : (pickError ?? '\u00a0')}
            </p>
          </div>
          <input ref={fileRef} type="file" accept=".db,.sqlite,application/octet-stream" className="sr-only" tabIndex={-1} onChange={e => pick(e.target.files?.[0])} />
          <button type="button" className={BUTTON} disabled={checking} onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden />
            בחירת קובץ לשחזור
          </button>
        </section>
      </div>

      <section className="space-y-3 rounded-2xl surface p-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">עותקים אוטומטיים</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            לפני עדכון מבנה הנתונים ולפני שחזור נשמר עותק בשרת. נשארים 5 האחרונים מכל סוג.
          </p>
        </div>
        {initialCopies.length === 0 ? (
          <p className="text-sm text-muted-foreground">עוד אין עותקים.</p>
        ) : (
          <ul className="divide-y divide-border">
            {initialCopies.map(c => (
              <li key={c.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{KIND[c.kind]}</p>
                  <p className="text-muted-foreground">
                    {when(c.at)} · <span dir="ltr" className="tabular-nums">{size(c.bytes)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-muted px-4 text-sm font-medium transition-[background-color,transform] duration-quick ease-ui hover:bg-muted/70 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setTarget({ kind: 'copy', name: c.name })}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  הורדה
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={o => !o && close()}
        onConfirm={confirm}
        destructive={restoring}
        title={restoring ? 'לשחזר מהגיבוי?' : 'להוריד גיבוי?'}
        description={
          target?.kind === 'restore' ? (
            <>
              <p>בגיבוי הזה:</p>
              <ul className="list-disc space-y-0.5 ps-5">
                <li>{target.summary.newestTransaction ? `התנועה האחרונה מ-${day(target.summary.newestTransaction)}` : 'אין תנועות'}</li>
                <li>{target.summary.accounts} חשבונות וכרטיסים</li>
                <li>{target.summary.transactions} תנועות</li>
                <li>{target.summary.people} אנשים</li>
              </ul>
              <p className="font-medium text-foreground">השחזור מחליף את כל הנתונים הנוכחיים. עותק של הנתונים הנוכחיים נשמר, ואפשר להוריד אותו מכאן.</p>
              <p>האפליקציה תופעל מחדש לכמה שניות. האנשים והמכשירים באים מהגיבוי, אז ייתכן שתצטרכו להתחבר שוב.</p>
            </>
          ) : target?.kind === 'copy' ? (
            <p>מורידים את העותק שנשמר ב-{when(initialCopies.find(c => c.name === target.name)?.at ?? 0)}.</p>
          ) : (
            <p>הקובץ כולל את כל הנתונים. שמרו אותו במקום פרטי.</p>
          )
        }
        confirmLabel={restoring ? 'שחזור' : 'הורדה'}
        busy={busy}
        busyLabel={restoring ? 'משחזר…' : 'מכין…'}
        error={error}
      >
        {identity}
      </ConfirmDialog>

      {restarting && (
        <div role="alert" className="fixed inset-0 z-[60] flex items-center justify-center bg-background/90 p-6 text-center">
          <div className="max-w-sm space-y-2">
            <p className="text-lg font-semibold">{restarting === 'automatic' ? 'מפעיל מחדש…' : 'הגיבוי מוכן להחלפה'}</p>
            <p className="text-sm text-muted-foreground text-pretty">
              {restarting === 'automatic'
                ? 'העמוד ייטען מחדש כשהאפליקציה תחזור. זה לוקח כמה שניות.'
                : 'האפליקציה רצה כאן בלי הפעלה מחדש אוטומטית. עצרו אותה והפעילו שוב (npm run dev), והגיבוי יוחלף בהפעלה.'}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
