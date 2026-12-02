'use client'

import { useState } from 'react'
import { CopyLine } from '@/components/install/guide'
import { secondaryButton } from '@/components/auth/ui'
import { SettingCard } from './app-setting-controls'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { formatDate } from '@/lib/utils/date'
import { cn } from '@/lib/utils/cn'

export interface AskConnection {
  id: string
  clientName: string
  personName: string
  createdAt: string
  lastUsedAt: string
}
export interface AskView {
  enabled: boolean
  locked: boolean
  address: string
  connections: AskConnection[]
}

const DOCS = 'https://github.com/JordanYefet/Tazrim/blob/main/docs/ai-agents.md'
const GENERIC_ERROR = 'משהו השתבש. נסו שוב'

/** The window that asks before an app is removed: the title asks, the description says what happens (never the same words twice) */
export function removeConfirmOptions(clientName: string) {
  return {
    title: (<>להסיר את <bdi>{clientName}</bdi>?</>),
    description: <p>הגישה שלה נעצרת מיד.</p>,
    confirmLabel: 'הסרה',
  }
}

/**
 * Settings → Advanced → AI assistant (ENG-82): the switch for the read-only MCP connection, what
 * leaves the machine, the address for this computer, and the connected apps. Off, the address and
 * the list stay where they are, dimmed.
 */
export function AskSettings({ initial }: { initial: AskView }) {
  const [view, setView] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const { enabled, locked } = view

  async function call(url: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? GENERIC_ERROR)
      }
      const fresh = await fetch('/api/settings/mcp')
      if (!fresh.ok) throw new Error(GENERIC_ERROR)
      setView(await fresh.json())
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function toggle() {
    const next = !enabled
    if (!next && view.connections.length > 0) {
      const ok = await confirm({ title: 'כיבוי מנתק את כל האפליקציות המחוברות. כדי לחבר שוב צריך לאשר מחדש.', confirmLabel: 'כיבוי' })
      if (!ok) return
    }
    await call('/api/settings/mcp', 'PUT', { enabled: next })
  }

  async function remove(c: AskConnection) {
    const ok = await confirm(removeConfirmOptions(c.clientName))
    if (ok) await call(`/api/settings/mcp/connections/${encodeURIComponent(c.id)}`, 'DELETE')
  }

  return (
    <div className="space-y-4">
      <SettingCard
        title="חיבור"
        help="כשאתם שואלים, תוצאות הכלים (סכומים, השוואות, ושורות בודדות כשהשאלה צריכה אותן) נשלחות לספק ה-AI שחיברתם. מסד הנתונים עצמו לא יוצא מהמחשב. לא נשלחים אף פעם: סיסמאות לבנק ולכרטיסים, שום דבר מהכספת, מספרי חשבון וכרטיס, הערות ושמות קבצים. רק מודל שרץ על המחשב עצמו משאיר הכל כאן."
        locked={locked}
        error={error}
      >
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span id="sw-mcp" className="text-sm">לאפשר חיבור</span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-labelledby="sw-mcp"
            disabled={locked || busy}
            onClick={toggle}
            className="group -me-0.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none disabled:opacity-50"
          >
            <span
              aria-hidden
              className={cn(
                'relative inline-flex h-6 w-10 items-center rounded-full transition-colors duration-fast ease-ui group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background',
                enabled ? 'bg-primary' : 'bg-muted-foreground/30'
              )}
            >
              <span className={cn('absolute start-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-fast ease-ui motion-reduce:transition-none', enabled && '-translate-x-4')} />
            </span>
          </button>
        </div>
      </SettingCard>

      <section aria-disabled={!enabled} className={cn('space-y-5 rounded-2xl surface p-4 md:p-5', !enabled && 'opacity-50')}>
        <div className="space-y-1.5">
          <h2 className="text-[0.9375rem] font-semibold">כתובת החיבור (רק מהמחשב הזה)</h2>
          <CopyLine text={view.address} />
        </div>
        <div className="space-y-2">
          <h2 className="text-[0.9375rem] font-semibold">אפליקציות מחוברות</h2>
          {view.connections.length === 0 ? (
            <p className="text-sm text-muted-foreground">עדיין לא חוברה אפליקציה.</p>
          ) : (
            <ul className="divide-y">
              {view.connections.map(c => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      <bdi>{c.clientName}</bdi> · <bdi>{c.personName}</bdi>
                    </p>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      חוברה ב־{formatDate(c.createdAt)} · שימוש אחרון {formatDate(c.lastUsedAt)}
                    </p>
                  </div>
                  <button type="button" disabled={busy || !enabled} onClick={() => remove(c)} aria-label={`הסרה: ${c.clientName}`} className={cn(secondaryButton, 'shrink-0')}>
                    הסרה
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="text-sm">
        <a href={DOCS} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
          איך מחברים את Claude או מודל מקומי
        </a>
      </p>
      {dialog}
    </div>
  )
}
