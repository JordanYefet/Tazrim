import { headers } from 'next/headers'
import { listAccountsWithCounts } from '@/lib/db/accounts'
import { getCardPayerEvidence, localToday } from '@/lib/db/card-payers'
import { getCushion } from '@/lib/db/settings'
import { isImportSupported } from '@/lib/upload/import'
import { AccountsManager, type ManagedAccount } from '@/components/accounts/accounts-manager'
import { parseNewKind } from '@/components/accounts/account-kinds'
import { AdminOnly } from '@/components/settings/admin-only'
import { BackupSettings } from '@/components/settings/backup-settings'
import { CushionSetting } from '@/components/settings/cushion-setting'
import { ImportProfilesManager } from '@/components/settings/import-profiles-manager'
import { SettingsBlock } from '@/components/settings/settings-block'
import { listImportProfiles } from '@/lib/db/import-profiles'
import { toProfileView } from '@/lib/import/profile-view'
import { BANK_COLORS, CARD_COLORS } from '@/lib/nav/state'
import { prisma } from '@/lib/db/client'
import { isAuthRequired } from '@/lib/auth/config'
import { currentSession, viewerIsAdmin } from '@/lib/auth/http'
import { hasOwnPassword } from '@/lib/auth/household'
import { listCopies } from '@/lib/backup'
import { isReadOnly } from '@/lib/read-only'
import { maySync } from '@/lib/sync/access'
import { matchSignIns } from '@/lib/accounts/sign-ins'
import { settingsMode } from '@/lib/settings/mode'
import { visibleSections } from '@/lib/settings/sections'
import type { SyncReadiness } from '@/components/accounts/add-account-sheet'
import type { AccountSource } from '@/components/accounts/data-source'

/** Settings → Data: accounts and cards, backup, the projection's cushion, import mappings (each was a page) */
export async function DataGroup({ newParam }: { newParam?: string }) {
  const show = new Set(visibleSections('data', settingsMode()))
  const [accounts, backup, cushion, profiles] = await Promise.all([
    accountsProps(),
    show.has('backup') ? backupProps() : null,
    getCushion(),
    listImportProfiles().then(p => p.map(toProfileView)),
  ])
  return (
    <>
      <SettingsBlock id="accounts">
        <AccountsManager accounts={accounts.accounts} initialNewKind={parseNewKind(newParam)} payerEvidence={accounts.payerEvidence} today={accounts.today} sync={accounts.sync} />
      </SettingsBlock>
      {backup && (
        <SettingsBlock id="backup" title="גיבוי ושחזור" description="הורדת כל הנתונים לקובץ אחד, ושחזור מקובץ כזה.">
          <AdminOnly admin={backup.admin}>
            <BackupSettings confirmIdentity={backup.confirmIdentity} hasPassword={backup.hasPassword} initialCopies={backup.admin ? listCopies() : []} />
          </AdminOnly>
        </SettingsBlock>
      )}
      <SettingsBlock id="projection" title="תחזית">
        <CushionSetting initial={cushion} />
      </SettingsBlock>
      <SettingsBlock id="import-profiles">
        <ImportProfilesManager profiles={profiles} />
      </SettingsBlock>
    </>
  )
}

async function backupProps() {
  const auth = isAuthRequired()
  const session = auth ? await currentSession() : null
  const admin = await viewerIsAdmin()
  return { admin, confirmIdentity: auth, hasPassword: session ? await hasOwnPassword(session.personId) : false }
}

async function accountsProps() {
  // The colour each account has by position (dots, charts), as in the nav: the brand default's fallback
  const position = { BANK: 0, CREDIT_CARD: 0 } as Record<string, number>
  const positionColor = (kind: string, archived: boolean) => {
    const colors = kind === 'BANK' ? BANK_COLORS : kind === 'CREDIT_CARD' ? CARD_COLORS : null
    if (!colors || archived) return undefined
    return colors[position[kind]++ % colors.length]
  }
  const now = new Date()
  const [profileRows, rows, payerEvidence, signIns, links] = await Promise.all([
    listImportProfiles(),
    listAccountsWithCounts(),
    getCardPayerEvidence(now),
    // Names only: the sealed fields never leave the vault
    prisma.bankCredential.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, company: true, label: true, accountId: true, updatedAt: true } }),
    prisma.syncLink.findMany({ orderBy: { createdAt: 'asc' }, select: { company: true, accountId: true, ignored: true, lastSyncedAt: true } }),
  ])
  const signInOf = matchSignIns(
    signIns.map(s => ({ ...s, updatedAt: s.updatedAt.toISOString() })),
    links.map(l => ({ ...l, lastSyncedAt: l.lastSyncedAt?.toISOString() ?? null }))
  )
  // An account can't sync without the vault, and the vault needs the passkey login
  const sync: SyncReadiness = isReadOnly()
    ? { available: false, reason: 'לא זמין בגרסת ההדגמה' }
    : !isAuthRequired()
      ? { available: false, reason: 'צריך כניסה עם מפתח (Face ID או Touch ID), כי פרטי הכניסה נשמרים בכספת' }
      : maySync(await headers())
        ? { available: true, reason: null }
        : { available: false, reason: 'לא זמין מהמכשיר הזה' }
  const ownProfile = (a: { id: string; kind: string }) => {
    const p = profileRows.find(p => p.accountId === a.id && p.accountKind === a.kind)
    return p ? { id: p.id, name: p.name } : null
  }
  const colors = new Map<string, string | undefined>()
  const base = rows.map(a => {
    const c = positionColor(a.kind, a.archived)
    colors.set(a.id, c)
    return { a, c }
  })
  const sourceOf = (id: string): AccountSource | null => {
    const s = signInOf.get(id)
    if (!s) return null
    return {
      credentialId: s.credentialId,
      company: s.company,
      updatedAt: s.updatedAt,
      lastSyncedAt: s.lastSyncedAt,
      shares: s.accountIds
        .filter(other => other !== id)
        .flatMap(other => {
          const o = rows.find(r => r.id === other)
          return o && (o.kind === 'BANK' || o.kind === 'CREDIT_CARD')
            ? [{ id: o.id, kind: o.kind, provider: o.provider, displayName: o.displayName, cardLastFour: o.cardLastFour, color: o.color, positionColor: colors.get(o.id) }]
            : []
        }),
    }
  }
  const accounts: ManagedAccount[] = base.map(({ a, c }) => ({
    id: a.id,
    kind: a.kind,
    provider: a.provider,
    displayName: a.displayName,
    cardLastFour: a.cardLastFour,
    cardNetwork: a.cardNetwork,
    color: a.color,
    archived: a.archived,
    transactionCount: a.transactionCount,
    uploadCount: a.counts.uploads,
    importSupported: isImportSupported(a),
    importProfile: ownProfile(a),
    positionColor: c,
    payerAccountId: a.payerAccountId,
    source: sourceOf(a.id),
  }))
  return { accounts, payerEvidence, today: localToday(now), sync }
}
