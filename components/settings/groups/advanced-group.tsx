import { Suspense } from 'react'
import { headers } from 'next/headers'
import { EgressSettings } from '@/components/egress/egress-settings'
import { AskSettings } from '@/components/settings/ask-settings'
import { AdminOnly } from '@/components/settings/admin-only'
import { DangerZone } from '@/components/settings/danger-zone'
import { DebugSettings } from '@/components/settings/debug-settings'
import { NetworkSettings } from '@/components/settings/network-settings'
import { SettingsCardSkeleton } from '@/components/settings/settings-skeleton'
import { SettingsBlock } from '@/components/settings/settings-block'
import { SigninSettings } from '@/components/settings/signin-settings'
import { TopologyMap } from '@/components/settings/topology/topology-map'
import { isAuthRequired } from '@/lib/auth/config'
import { currentSession, viewerIsAdmin } from '@/lib/auth/http'
import { hasOwnPassword } from '@/lib/auth/household'
import { mayUseEgress } from '@/lib/egress/access'
import { getEgressView } from '@/lib/egress/helper'
import { getInstallView } from '@/lib/install/config'
import { getNetworkInfo } from '@/lib/install/network'
import { mayUseLogs } from '@/lib/log/access'
import { getShowBrowser, inDocker } from '@/lib/log/browser-flag'
import { issuer } from '@/lib/ask/gate'
import { listConnections } from '@/lib/ask/oauth/store'
import { getAppSettingsView } from '@/lib/settings/app-settings'
import { settingsMode } from '@/lib/settings/mode'
import { visibleSections } from '@/lib/settings/sections'
import { loadTopology } from '@/lib/topology/server'

const QUIET = 'surface rounded-2xl p-5 text-sm text-muted-foreground text-pretty'

/**
 * Settings → Advanced: the live map, phones and network, network isolation, sign-in, debug, and the danger zone last.
 * The first three ask the update helper (another container), which can take seconds: each comes in on its own, under
 * its title, and the rest of the tab doesn't wait for them.
 */
export async function AdvancedGroup() {
  const show = new Set(visibleSections('advanced', settingsMode()))
  const auth = isAuthRequired()
  const requestHeaders = await headers()
  const admin = await viewerIsAdmin()
  const session = auth ? await currentSession() : null
  const egressAllowed = show.has('egress') && mayUseEgress(requestHeaders)
  const [signinView, askView, hasPassword] = await Promise.all([
    show.has('signin') ? getAppSettingsView() : null,
    show.has('ask')
      ? Promise.all([getAppSettingsView(), listConnections()]).then(([v, connections]) => ({ enabled: v.mcp.value, locked: v.mcp.locked, address: `${issuer()}/api/mcp`, connections: admin ? connections : [] }))
      : null,
    session ? hasOwnPassword(session.personId) : false,
  ])
  const logsAllowed = show.has('debug') && mayUseLogs(requestHeaders)

  return (
    <>
      {show.has('topology') && (
        <div dir="ltr" lang="en" className="text-left">
          <SettingsBlock id="topology" title="Live topology" description="What is running right now, and where traffic is allowed to go. Hover or tap a part for details.">
            <Suspense fallback={<SettingsCardSkeleton rows={6} className="h-[52rem] md:h-[34rem]" />}>
              <Topology withLog={mayUseEgress(requestHeaders)} />
            </Suspense>
          </SettingsBlock>
        </div>
      )}
      {show.has('network') && (
        <SettingsBlock id="network" title="טלפונים ורשת" description="פתיחה של תזרים מטלפון או מטאבלט ברשת הביתית, חיבור מוצפן, והכתובות של המחשב.">
          <AdminOnly admin={admin}>
            <Suspense fallback={<SettingsCardSkeleton rows={10} className="h-[132rem] md:h-[121rem]" />}>
              <Network />
            </Suspense>
          </AdminOnly>
        </SettingsBlock>
      )}
      {show.has('egress') && (
        <SettingsBlock id="egress" title="בידוד רשת" description="הקונטיינר של תזרים מדבר רק עם הבנקים וחברות האשראי, דרך פרוקסי שמסנן את השאר.">
          {egressAllowed ? (
            <Suspense fallback={<SettingsCardSkeleton rows={1} />}>
              <Egress admin={admin} />
            </Suspense>
          ) : (
            <p className={QUIET}>
              {`${auth ? 'בידוד הרשת זמין רק למי שמחובר.' : 'בידוד הרשת זמין רק מהמחשב שהאפליקציה רצה עליו.'} אפשר לפתוח את האפליקציה משם, או להפעיל כניסה עם מפתח.`}
            </p>
          )}
        </SettingsBlock>
      )}
      {signinView && (
        <SettingsBlock id="signin" title="כניסה" description="מאילו כתובות אפשר להיכנס, ואיך סיסמאות עוברות ברשת.">
          <AdminOnly admin={admin}>
            <SigninSettings view={signinView} />
          </AdminOnly>
        </SettingsBlock>
      )}
      {askView && (
        <SettingsBlock id="ask" title="עוזר AI" description="העוזר שלכם (Claude, או מודל שרץ על המחשב) קורא את הנתונים של תזרים ועונה על שאלות. קריאה בלבד, ורק מהמחשב הזה.">
          <AdminOnly admin={admin}>
            <AskSettings initial={askView} />
          </AdminOnly>
        </SettingsBlock>
      )}
      {show.has('debug') && (
        <SettingsBlock id="debug">
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <h2 className="text-xl font-semibold tracking-tight">דיבאג</h2>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[0.8125rem] text-muted-foreground">{auth ? 'רק למי שמחובר' : 'רק מהמחשב הזה'}</span>
            </div>
            <p className="max-w-[40rem] text-[0.9375rem] leading-relaxed text-muted-foreground text-pretty">
              כשמשהו לא עובד, החלון מראה מה קרה: כל טעינת דף וכל בקשה לשרת, עם מה שנשלח וה-status שחזר, ושלבי הסנכרון. הלוגים נשמרים רק בזיכרון של השרת (500 השורות האחרונות) ונמחקים בהפעלה מחדש.
            </p>
          </div>
          {logsAllowed ? (
            <DebugSettings inDocker={inDocker()} initialShowBrowser={getShowBrowser()} />
          ) : (
            <p className={QUIET}>
              הדיבאג זמין רק מהמחשב שהאפליקציה רצה עליו, כי הוא מראה מה השרת עושה ומשנה את דפדפן הסנכרון. פותחים את האפליקציה מהמחשב הזה, או מפעילים כניסה עם מפתח, ואז אפשר להפעיל אותו מכל מכשיר.
            </p>
          )}
        </SettingsBlock>
      )}
      <SettingsBlock id="danger">
        <AdminOnly admin={admin}>
          <DangerZone confirmIdentity={auth} hasPassword={hasPassword} />
        </AdminOnly>
      </SettingsBlock>
    </>
  )
}

async function Topology({ withLog }: { withLog: boolean }) {
  const topology = await loadTopology(withLog).catch(() => null)
  return (
    <div className="settings-arrive">
      {topology ? <TopologyMap initial={topology} /> : <p className={QUIET}>The map is not available right now. Refresh the page to try again.</p>}
    </div>
  )
}

async function Network() {
  const [install, network] = await Promise.all([getInstallView(), getNetworkInfo()])
  return (
    <div className="settings-arrive">
      <NetworkSettings initial={install} network={network} />
    </div>
  )
}

async function Egress({ admin }: { admin: boolean }) {
  const egress = await getEgressView().catch(() => null)
  return (
    <div className="settings-arrive">
      {egress ? (
        <AdminOnly admin={admin}>
          <EgressSettings initial={egress} />
        </AdminOnly>
      ) : (
        <p className={QUIET}>לא הצלחנו לקרוא את מצב הבידוד. נסו לרענן את הדף.</p>
      )}
    </div>
  )
}
