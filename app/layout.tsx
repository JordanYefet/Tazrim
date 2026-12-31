import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { cookies, headers } from 'next/headers'
import './globals.css'
import { assistantHebrew, assistantLatin, heeboHebrew, heeboLatin } from './fonts'
import { Providers } from './providers'
import { Sidebar } from '@/components/layout/sidebar'
import { BottomNav } from '@/components/layout/bottom-nav'
import { Header } from '@/components/layout/header'
import { ReadOnlyGuard, ReadOnlyProvider } from '@/components/layout/read-only-guard'
import { FreshData } from '@/components/layout/fresh-data'
import { PullToRefresh } from '@/components/layout/pull-to-refresh'
import { PageMain } from '@/components/layout/page-main'
import { isReadOnly } from '@/lib/read-only'
import { maySync } from '@/lib/sync/access'
import { LogWindow } from '@/components/logs/log-window'
import { BARE_HEADER } from '@/lib/auth/config'
import { NavSectionsProvider } from '@/components/layout/nav-context'
import { MeProvider, type Me } from '@/components/layout/profile-menu'
import { isAuthRequired } from '@/lib/auth/config'
import { currentSession } from '@/lib/auth/http'
import { prisma } from '@/lib/db/client'
import { PeriodProvider } from '@/components/layout/period-context'
import { getPeriod } from '@/lib/period-server'
import { currentMonth } from '@/lib/period'
import { listAccounts } from '@/lib/db/accounts'
import { BRAND } from '@/lib/brand/colors'
import { BackgroundProvider } from '@/components/background/background-provider'
import { BACKGROUND_COOKIE, backgroundHtmlAttributes, backgroundHtmlStyle, parseBackgroundCookie } from '@/lib/background/setting'
import { getAvatars } from '@/lib/preferences/avatar'
import { getStoredBackground } from '@/lib/preferences/background'
import { getStoredA11y } from '@/lib/preferences/accessibility'
import { A11Y_COOKIE, a11yAttribute, parseA11y } from '@/lib/a11y/settings'
import { A11yProvider } from '@/components/a11y/a11y-provider'
import { preferenceOwner } from '@/lib/preferences/owner'
import { tileStyle, tileUrl } from '@/lib/background/tile-svg'
import { PRIVACY_COOKIE, parsePrivacyCookie } from '@/lib/privacy'
import { PrivacyProvider } from '@/components/layout/privacy'
import { RollBlurDefs } from '@/components/ui/rolling-number'
import {
  SECTIONS_COOKIE,
  SIDEBAR_COOKIE,
  buildNavSections,
  parseClosedSections,
  parseSidebarCollapsed,
} from '@/lib/nav/state'

export const metadata: Metadata = {
  title: 'תזרים',
  description: 'ניהול פיננסי אישי',
  // Installed on an iPhone home screen: opens full screen, with the system status bar
  appleWebApp: { capable: true, title: 'תזרים', statusBarStyle: 'default' },
}

// viewport-fit=cover so env(safe-area-inset-*) is non-zero on phones with a home indicator.
// themeColor tints the installed app's title bar / phone status bar to match the header (--card).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: BRAND.lightCard },
    { media: '(prefers-color-scheme: dark)', color: BRAND.darkCard },
  ],
}

const fontVars = `${heeboHebrew.variable} ${heeboLatin.variable} ${assistantHebrew.variable} ${assistantLatin.variable}`

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Sign-in, first run and invites (ENG-89): the page alone, with no sidebar, header or account data
  const requestHeaders = await headers()
  if (requestHeaders.get(BARE_HEADER) === '1') {
    const bareJar = await cookies()
    const background = parseBackgroundCookie(bareJar.get(BACKGROUND_COOKIE)?.value)
    const bareA11y = parseA11y(bareJar.get(A11Y_COOKIE)?.value)
    return (
      <html
        lang="he"
        dir="rtl"
        className={fontVars}
        data-a11y={a11yAttribute(bareA11y) || undefined}
        {...backgroundHtmlAttributes(background)}
        style={{ ...backgroundHtmlStyle(background), ...tileStyle(background, tileUrl) } as React.CSSProperties}
        suppressHydrationWarning
      >
        <body>
          <RollBlurDefs />
          <Providers>
            <main id="main" tabIndex={-1} className="outline-none">{children}</main>
          </Providers>
        </body>
      </html>
    )
  }

  // The sidebar mode comes from a cookie so the first paint already has the right width
  // The remembered period too (ENG-63): links carry it from the first paint
  const [jar, accounts, remembered, me, owner] = await Promise.all([cookies(), listAccounts(), getPeriod(null), signedInPerson(), preferenceOwner()])
  const sections = buildNavSections(accounts)
  const initialPeriod = remembered.month ? { year: remembered.year, month: remembered.month } : { year: remembered.year }
  // The page background (ENG-72): the one stored for whoever is signed in, the same on all
  // their devices; else (nothing stored yet, the demo) this device's cookie
  const stored = owner === undefined ? null : await getStoredBackground(owner).catch(() => null)
  const background = stored ?? parseBackgroundCookie(jar.get(BACKGROUND_COOKIE)?.value)
  // The accessibility options (ENG-128): the same way, so their classes are on <html> from the first paint
  const storedA11y = owner === undefined ? null : await getStoredA11y(owner).catch(() => null)
  const a11y = storedA11y ?? parseA11y(jar.get(A11Y_COOKIE)?.value)

  // The public demo (lib/read-only.ts): the app as usual, nothing saved
  const readOnly = isReadOnly()
  // The debug window (ENG-104) is for whoever may start a bank sync, and never in the demo
  const logsAllowed = !readOnly && maySync(requestHeaders)
  // Privacy mode (ENG-127): rendered hidden from the first paint, so amounts never flash
  const privacy = parsePrivacyCookie(jar.get(PRIVACY_COOKIE)?.value)

  return (
    <html
      lang="he"
      dir="rtl"
      className={fontVars}
      data-a11y={a11yAttribute(a11y) || undefined}
      data-privacy={privacy ? 'on' : undefined}
      {...backgroundHtmlAttributes(background)}
      style={{ ...backgroundHtmlStyle(background), ...tileStyle(background, tileUrl) } as React.CSSProperties}
      suppressHydrationWarning
    >
      <body>
        {/* The first stop for the keyboard: jumps past the sidebar and header to the page (components/layout/page-main.tsx) */}
        <a href="#main" className="skip-link">דילוג לתוכן הראשי</a>
        <RollBlurDefs />
        <Providers>
          <BackgroundProvider initial={background} synced={owner !== undefined}>
          <A11yProvider initial={a11y} synced={owner !== undefined}>
          <PeriodProvider initial={initialPeriod} today={currentMonth()}>
            <MeProvider me={me}>
            <PrivacyProvider initial={privacy}>
            <NavSectionsProvider sections={sections}>
            <ReadOnlyProvider readOnly={readOnly}>
              <div className="flex min-h-screen">
                <Sidebar
                  initialCollapsed={parseSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
                  initialClosed={parseClosedSections(jar.get(SECTIONS_COOKIE)?.value)}
                />
                <div className="flex flex-col flex-1 min-w-0">
                  <Suspense fallback={<div className="h-14 border-b bg-card" />}><Header readOnly={readOnly} /></Suspense>
                  {/* Dims in place while the period changes (components/layout/period-context.tsx) */}
                  <PageMain className="flex-1 p-4 md:p-6 pb-[calc(5.75rem+max(0.75rem,env(safe-area-inset-bottom)))] md:pb-6">
                    {children}
                  </PageMain>
                </div>
              </div>
              <BottomNav />
              <LogWindow allowed={logsAllowed} />
              <FreshData />
              <PullToRefresh />
              <ReadOnlyGuard readOnly={readOnly} />
            </ReadOnlyProvider>
            </NavSectionsProvider>
            </PrivacyProvider>
            </MeProvider>
          </PeriodProvider>
          </A11yProvider>
          </BackgroundProvider>
        </Providers>
      </body>
    </html>
  )
}

/** Who is signed in, for the profile menu (ENG-89); null with the login off */
async function signedInPerson(): Promise<Me | null> {
  if (!isAuthRequired()) return null
  const session = await currentSession()
  if (!session) return null
  const passkey = session.passkeyId ? await prisma.passkey.findUnique({ where: { id: session.passkeyId }, select: { label: true } }) : null
  const avatar = (await getAvatars([session.personId]).catch(() => null))?.get(session.personId) ?? null
  return { name: session.personName, device: passkey?.label ?? null, avatar }
}
