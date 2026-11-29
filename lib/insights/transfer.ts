/**
 * Transfers between the owner's own accounts (ENG-30). A transfer is not spending or income, so it
 * counts like a hidden (`ignored`) row in every number; it only stays in the lists, with a chip.
 * The ONE rule: anything that adds rows up, detects, suggests or categorises uses `countsInTotals`
 * (in memory) or `COUNTED_BANK_ROWS` (lib/db/bank-counts.ts, in a query), never `ignored` alone.
 */

/** The marks of a bank row that take it out of the numbers */
export interface TransferMarks {
  ignored: boolean
  transfer?: boolean
}

/** True when the row counts in totals, insights and detectors: neither hidden nor a transfer */
export const countsInTotals = (row: TransferMarks): boolean => !row.ignored && !row.transfer

/** The chip's text (direction: a debit goes TO the account, a credit comes FROM it) */
export function transferLabel(row: { debit: number; credit: number }, targetName?: string | null): string {
  const out = row.debit > 0
  if (!targetName) return out ? 'העברה לחשבון שלי' : 'העברה מחשבון שלי'
  // In RTL text the arrow points the way the sentence reads on: ← goes to the target, → comes from it
  return `העברה ${out ? '←' : '→'} ${targetName}`
}
