import { SwitchSetting, TextSetting } from './app-setting-controls'
import type { AppSettingsView } from '@/lib/settings/app-settings'

/**
 * Settings → Advanced → Sign-in (ENG-145): the addresses allowed to sign in and passwords over
 * https only. A value set in `.env` shows locked. Changes apply at once.
 */
export function SigninSettings({ view }: { view: AppSettingsView }) {
  return (
    <div className="space-y-6">
      <TextSetting
        name="origins"
        title="כתובות מורשות לכניסה"
        help="ברוב הבתים משאירים ריק, וכך אפשר להיכנס מכל כתובת. זה נחוץ רק כשתזרים נגיש מחוץ לבית, למשל בדומיין ציבורי: כותבים כאן את הכתובות המלאות, מופרדות בפסיקים, וכניסה מכל כתובת אחרת נחסמת. כתובת שחסרה ברשימה לא תוכל להיכנס, אז כוללים כל כתובת שמשתמשים בה."
        label="כתובות מורשות"
        placeholder="https://tazrim.example.com"
        value={view.origins.value}
        locked={view.origins.locked}
      />
      <SwitchSetting
        name="requireHttps"
        title="סיסמאות רק בחיבור מאובטח"
        help="כבוי: אפשר להיכנס עם סיסמה גם בכתובת רגילה (http) ברשת הביתית, וכך הכול עובד מהטלפון בלי הגדרות. אבל הסיסמה עוברת בלי הצפנה ברשת ה-Wi-Fi. מופעל: סיסמה עובדת רק ב-https או על המחשב עצמו."
        switchLabel="לדרוש https לסיסמאות"
        value={view.requireHttps.value}
        locked={view.requireHttps.locked}
      />
    </div>
  )
}
