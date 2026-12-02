/** Keeps card and account numbers out of tool output (ENG-82). */

/** An account's name without its card last four or any run of 4+ digits (synced cards are named "MAX 1234"). */
export function accountLabel(a: { displayName: string; cardLastFour?: string | null; kind: 'BANK' | 'CREDIT_CARD' }): string {
  let name = a.displayName
  if (a.cardLastFour) name = name.split(a.cardLastFour).join(' ')
  name = name
    .replace(/\d{4,}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-/.,]+|[\s\-/.,]+$/g, '')
    .trim()
  if (name) return name
  return a.kind === 'BANK' ? 'חשבון בנק' : 'כרטיס אשראי'
}

const inRange = (v: string, max: number) => Number(v) >= 1 && Number(v) <= max
const isDate = (m: string) => {
  const p = m.split('-')
  if (p.length !== 3) return false
  const [a, b, c] = p
  if (/^\d{4}$/.test(a)) return /^\d{1,2}$/.test(b) && /^\d{1,2}$/.test(c) && inRange(b, 12) && inRange(c, 31)
  return /^\d{1,2}$/.test(a) && /^\d{1,2}$/.test(b) && /^(\d{2}|\d{4})$/.test(c) && inRange(a, 31) && inRange(b, 12)
}

/** Replaces every number of 6+ digits (groups joined by '-') with '••••'; dates stay readable. */
export function maskLongNumbers(text: string): string {
  return text.replace(/\d+(?:-\d+)*/g, m => (!isDate(m) && m.replace(/\D/g, '').length >= 6 ? '••••' : m))
}
