import { PeopleSettings } from '@/components/settings/people-settings'
import { SelectSetting } from '@/components/settings/app-setting-controls'
import { AdminOnly } from '@/components/settings/admin-only'
import { SettingsBlock } from '@/components/settings/settings-block'
import { VaultSettings } from '@/components/vault/vault-settings'
import { peopleInfo } from '@/lib/auth/people-info'
import { viewerIsAdmin } from '@/lib/auth/http'
import { getAppSettingsView } from '@/lib/settings/app-settings'

/** Settings → People and vault (ENG-89, ENG-90); only with the login on, so only called then */
export async function AccessGroup({ recovered, open }: { recovered: boolean; open?: 'device' | 'password' }) {
  const [initial, { vaultIdleMinutes }, admin] = await Promise.all([peopleInfo(), getAppSettingsView(), viewerIsAdmin()])
  const options = [5, 10, 15, 30, 60, 120, 240].map(m => ({ value: String(m), label: m === 60 ? 'שעה' : m === 120 ? 'שעתיים' : m === 240 ? '4 שעות' : `${m} דקות` }))
  return (
    <>
      <SettingsBlock id="people">
        <PeopleSettings initial={JSON.parse(JSON.stringify(initial))} recovered={recovered} open={open} />
      </SettingsBlock>
      <SettingsBlock id="vault" className="space-y-6">
        <VaultSettings isAdmin={admin} />
        <AdminOnly admin={admin}>
          <SelectSetting
            name="vaultIdleMinutes"
            title="נעילה אחרי חוסר שימוש"
            help="הכספת ננעלת מעצמה אחרי הזמן הזה בלי שימוש, ואז צריך לפתוח אותה שוב עם Face ID או Touch ID. השינוי חל מיד על כספת פתוחה."
            label="דקות עד נעילה"
            value={String(vaultIdleMinutes.value)}
            locked={vaultIdleMinutes.locked}
            options={options}
          />
        </AdminOnly>
      </SettingsBlock>
    </>
  )
}
