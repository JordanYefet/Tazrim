import { SelectSetting } from './app-setting-controls'
import { TimeZoneSetting } from './time-zone-setting'
import type { AppSettingsView } from '@/lib/settings/app-settings'

const CONCURRENCY = Array.from({ length: 8 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))

/**
 * Settings → General (ENG-120): the time zone and how many banks sync at once. A value set
 * in `.env` shows locked. Changes apply at once.
 */
export function GeneralSettings({ view }: { view: AppSettingsView }) {
  return (
    <div className="space-y-6">
      <TimeZoneSetting setting={view.timeZone} />
      <SelectSetting
        name="syncConcurrency"
        title="בנקים בסנכרון אחד"
        help="כמה חברות מסתנכרנות במקביל ב״סנכרון הכול״. כל אחת פותחת דפדפן נפרד שרץ ברקע, ולכן ככל שיש יותר, המחשב עובד קשה יותר."
        label="מספר בנקים במקביל"
        value={String(view.syncConcurrency.value)}
        locked={view.syncConcurrency.locked}
        options={CONCURRENCY}
      />
    </div>
  )
}
