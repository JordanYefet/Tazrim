/**
 * The Prisma where-fragment of a bank row that counts in numbers (ENG-30): not hidden and not a
 * transfer between the owner's own accounts. Spread it into every bank query that adds up,
 * detects or suggests; lists that must show transfers use `ignored: false` only. Card rows have no
 * `transfer` column, so card queries keep their own `ignored: false`.
 */
export const COUNTED_BANK_ROWS = { ignored: false, transfer: false } as const
