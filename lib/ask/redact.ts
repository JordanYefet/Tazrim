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

/** Replaces every number of 6+ digits (groups may be joined by '-' or a space) with '••••'. */
export function maskLongNumbers(text: string): string {
  return text.replace(/\d+(?:[- ]\d+)*/g, m => (m.replace(/\D/g, '').length >= 6 ? '••••' : m))
}
