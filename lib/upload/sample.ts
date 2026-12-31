/**
 * The read-only demo's sample statement: a visitor sees how a file is read and its columns
 * mapped, and no file leaves their device (lib/read-only.ts). Every business, amount and
 * reference here is invented, as in scripts/seed-demo.mjs; the columns are the ones that
 * company's export has. Pure: the page needs the name and the address, the route the rows.
 */
import type { Account } from '@prisma/client'

export const SAMPLE_FILE_NAME = 'קובץ לדוגמה.xlsx'

export const sampleUrl = (accountId: string) => `/api/upload/sample?accountId=${encodeURIComponent(accountId)}`

type Cell = string | number | null

/** [day of last month, name, category, amount, note] */
const PURCHASES: [number, string, string, number, string?][] = [
  [2, 'סופר השכונה', 'מזון וצריכה', 312.4],
  [4, 'קפה בוקר טוב', 'מסעדות, קפה וברים', 38],
  [7, 'דלק בדרך', 'תחבורה ורכבים', 264.9],
  [9, 'בית מרקחת השכונתי', 'רפואה ובתי מרקחת', 87.3],
  [13, 'ספרים ועוד', 'פנאי, בידור וספורט', 94],
  [16, 'חנות אלקטרוניקה', 'חשמל ומחשבים', 450, 'תשלום 2 מתוך 6'],
  [19, 'פיצה על האש', 'מסעדות, קפה וברים', 126],
  [23, 'סופר השכונה', 'מזון וצריכה', 418.75],
  [26, 'חניון העיר', 'תחבורה ורכבים', 24],
]

/** [day of last month, description, amount: negative is money out] */
const MOVEMENTS: [number, string, number][] = [
  [1, 'שכר דירה', -5200],
  [4, 'ועד בית', -180],
  [6, 'חברת החשמל', -348.6],
  [9, 'משכורת - חברה לדוגמה בע"מ', 18200],
  [10, 'חיוב כרטיס אשראי', -2914.35],
  [15, 'העברה לחיסכון', -1500],
  [20, 'ביטוח רכב', -410],
  [24, 'החזר מחבר', 120],
]
const OPENING_BALANCE = 7400

/** Billing day of each card company in the demo's data (scripts/seed-demo.mjs) */
const BILLING_DAY: Record<string, number> = { max: 10, cal: 2, isracard: 15 }

const pad = (n: number) => String(n).padStart(2, '0')
const round = (n: number) => Math.round(n * 100) / 100

function cardRows(provider: string, lastFour: string, date: (d: number, sep?: string) => string, billing: (sep?: string) => string): Cell[][] {
  const total = round(PURCHASES.reduce((s, p) => s + p[3], 0))
  switch (provider) {
    // The billing date stands above the table
    case 'cal':
      return [
        [`פירוט עסקאות לדוגמה, כרטיס ${lastFour}`],
        [`עסקאות לחיוב ב-${billing()}: ${total} ₪`],
        [],
        ['תאריך עסקה', 'שם בית עסק', 'סכום עסקה', 'סכום חיוב', 'סוג עסקה', 'ענף', 'הערות'],
        ...PURCHASES.map(([d, name, category, amount, note]) => [date(d), name, amount, amount, note ? 'תשלומים' : 'רגילה', category, note ?? null]),
      ]
    case 'isracard':
      return [
        [`פירוט עסקאות לדוגמה, כרטיס ${lastFour}`],
        [`מועד חיוב ${billing()}`],
        [],
        ['תאריך רכישה', 'שם בית עסק', 'סכום עסקה', 'מטבע עסקה', 'סכום חיוב', 'מטבע חיוב', "מס' שובר", 'פירוט נוסף'],
        ...PURCHASES.map(([d, name, , amount, note], i) => [date(d), name, amount, '₪', amount, '₪', String(100000001 + i), note ?? null]),
      ]
    default:
      return [
        ['פירוט עסקאות לדוגמה'],
        [`כרטיס ${lastFour}`],
        [],
        ['תאריך עסקה', 'שם בית העסק', 'קטגוריה', '4 ספרות אחרונות של כרטיס האשראי', 'סוג עסקה', 'סכום חיוב', 'מטבע חיוב', 'סכום עסקה מקורי', 'מטבע עסקה מקורי', 'תאריך חיוב', 'הערות'],
        ...PURCHASES.map(([d, name, category, amount, note]) => [
          date(d, '-'), name, category, lastFour, note ? 'תשלומים' : 'רגילה', amount, '₪', amount, '₪', billing('-'), note ?? null,
        ]),
        ['סך הכל', null, null, null, null, total],
      ]
  }
}

function bankRows(provider: string, date: (d: number) => string): Cell[][] {
  let balance = OPENING_BALANCE
  const rows = MOVEMENTS.map(([d, description, amount], i) => {
    balance = round(balance + amount)
    return { date: date(d), description, amount, debit: amount < 0 ? -amount : null, credit: amount > 0 ? amount : null, balance, reference: String(200001 + i) }
  })
  const title = ['תנועות בחשבון (קובץ לדוגמה)']
  switch (provider) {
    case 'hapoalim':
      return [
        title,
        [],
        ['תאריך', 'הפעולה', 'אסמכתא', 'חובה', 'זכות', 'יתרה בש"ח'],
        ...rows.map(r => [r.date, r.description, r.reference, r.debit, r.credit, r.balance]),
      ]
    // One signed amount instead of two columns
    case 'discount':
      return [
        title,
        [],
        ['תאריך', 'תאריך ערך', 'תיאור התנועה', 'סכום', 'יתרה', 'אסמכתא'],
        ...rows.map(r => [r.date, r.date, r.description, r.amount, r.balance, r.reference]),
      ]
    default:
      return [
        title,
        [],
        ['תאריך', 'תיאור', 'בחובה', 'בזכות', 'היתרה בש"ח', 'הערה'],
        ...rows.map(r => [r.date, r.description, r.debit ?? 0, r.credit ?? 0, r.balance, null]),
      ]
  }
}

/** The sample's rows for an account: last month's activity, cards billed this month. */
export function sampleRows(account: Pick<Account, 'kind' | 'provider' | 'cardLastFour'>, today = new Date()): Cell[][] {
  const text = (d: Date, sep = '/') => [pad(d.getDate()), pad(d.getMonth() + 1), d.getFullYear()].join(sep)
  const lastMonth = (d: number, sep?: string) => text(new Date(today.getFullYear(), today.getMonth() - 1, d), sep)
  if (account.kind !== 'CREDIT_CARD') return bankRows(account.provider, lastMonth)
  const billing = new Date(today.getFullYear(), today.getMonth(), BILLING_DAY[account.provider] ?? 10)
  return cardRows(account.provider, account.cardLastFour ?? '0000', lastMonth, sep => text(billing, sep))
}
