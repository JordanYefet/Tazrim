/**
 * compare_periods (ENG-82): two month ranges, one scope, the delta explained per category, with the
 * top merchants and an "other" remainder inside each. Pure: works on AskRows, sums in integer agorot,
 * so category deltas add up to the delta and merchants + other add up to the category, exactly.
 *
 * The scope rules are those of `categoryTotals` (the category amounts are taken from it); merchants are
 * only a finer cut of the same rows. Annotations explain; they never change a total.
 */
import { CARD_ITEM_NAME } from '@/lib/insights/projection'
import { categoryTotals } from './totals'
import { maskCardDigits, maskLongNumbers } from './redact'
import { fromAgorot, monthIndex, toAgorot, type AskRows, type MonthRange, type Scope } from './types'

export const CARD_REMAINDER_MERCHANT = 'תשלום כרטיס ללא פירוט'
export const MERCHANTS_PER_CATEGORY = 5
export const MAX_ANNOTATIONS = 15
const NEW_OR_GONE_MIN = toAgorot(100)
const ONE_OFF_MIN = toAgorot(300)
const ONE_OFF_FACTOR = 3
const ONE_OFF_CAP = 5

export type AnnotationKind = 'new_merchant' | 'gone_merchant' | 'installment_started' | 'installment_ended' | 'large_one_off'

export interface Comparison {
  scope: Scope
  kind: 'expense' | 'income'
  a: { from: string; to: string; total: number }
  b: { from: string; to: string; total: number }
  delta: number
  /** always 'b minus a': a negative delta means b is lower than a */
  deltaMeaning: 'b minus a'
  categories: {
    name: string
    a: number
    b: number
    delta: number
    merchants: { name: string; a: number; b: number; delta: number }[]
    other: number
  }[]
  annotations: { kind: AnnotationKind; category: string; merchant: string; amount: number; date?: string }[]
  check: { sumOfCategoryDeltas: number; equalsDelta: true }
  notes: string[]
}

interface Line {
  month: string
  date: string
  category: string
  key: string
  description: string
  amount: number
  installment: boolean
  /** a bank payment of a card bill: explained by the card rows, never a merchant of its own to annotate */
  cardPayment: boolean
}

/** The rows a scope counts for a kind, as `monthBuckets` does: same filters, but kept per row. */
function lines(rows: AskRows, scope: Scope, kind: 'expense' | 'income'): Line[] {
  const out: Line[] = []
  if (scope !== 'cards') {
    for (const r of rows.bank) {
      const amount = toAgorot(kind === 'expense' ? r.debit : r.credit)
      if (!amount) continue
      if (kind === 'expense' && scope === 'all' && r.isCardPayment) continue
      out.push({ month: r.date.slice(0, 7), date: r.date, category: r.category, key: r.merchant, description: r.description, amount, installment: false, cardPayment: r.isCardPayment })
    }
  }
  if (kind === 'expense' && scope !== 'bank') {
    for (const c of rows.cards) {
      out.push({
        month: c.billingDate.slice(0, 7), date: c.billingDate, category: c.category, key: c.merchant,
        description: c.description, amount: toAgorot(c.amount), installment: c.isInstallment, cardPayment: false,
      })
    }
  }
  return out
}

const inRange = (month: string, r: MonthRange) => monthIndex(month) >= monthIndex(r.from) && monthIndex(month) <= monthIndex(r.to)
const median = (xs: number[]) => {
  const s = [...xs].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

interface Cell {
  category: string
  key: string
  a: number
  b: number
  aRows: number
  bRows: number
  aInst: number
  bInst: number
  aInstRows: number
  bInstRows: number
  cardPayment: boolean
}

export function comparePeriods(
  rows: AskRows,
  input: { a: MonthRange; b: MonthRange; scope: Scope; kind: 'expense' | 'income' }
): Comparison {
  const { a, b, scope, kind } = input
  const all = lines(rows, scope, kind)

  // Authoritative category amounts: the same function every other totals tool uses
  const catA = categoryTotals(rows, scope, a, kind)
  const catB = categoryTotals(rows, scope, b, kind)

  // Merchant cells per (category, normalised merchant) and the display spelling of each merchant
  const cells = new Map<string, Cell>()
  const spellings = new Map<string, Map<string, number>>()
  const inA: Line[] = []
  const inB: Line[] = []
  for (const l of all) {
    const ia = inRange(l.month, a)
    const ib = inRange(l.month, b)
    if (!ia && !ib) continue
    const id = `${l.category}\u0000${l.key}`
    let cell = cells.get(id)
    if (!cell) cells.set(id, (cell = { category: l.category, key: l.key, a: 0, b: 0, aRows: 0, bRows: 0, aInst: 0, bInst: 0, aInstRows: 0, bInstRows: 0, cardPayment: false }))
    if (l.cardPayment) cell.cardPayment = true
    if (ia) {
      cell.a += l.amount
      cell.aRows++
      if (l.installment) { cell.aInst += l.amount; cell.aInstRows++ }
      inA.push(l)
    }
    if (ib) {
      cell.b += l.amount
      cell.bRows++
      if (l.installment) { cell.bInst += l.amount; cell.bInstRows++ }
      inB.push(l)
    }
    const sp = spellings.get(l.key) ?? new Map<string, number>()
    sp.set(l.description, (sp.get(l.description) ?? 0) + 1)
    spellings.set(l.key, sp)
  }
  const display = (key: string) => {
    let best = ''
    let n = 0
    for (const [d, c] of spellings.get(key) ?? []) if (c > n) { best = d; n = c }
    return maskLongNumbers(maskCardDigits(best || key, rows.lastFours ?? []))
  }

  const names = new Set([...catA.keys(), ...catB.keys()])
  let totalA = 0
  let totalB = 0
  const categories: Comparison['categories'] = []
  for (const name of names) {
    const ca = catA.get(name) ?? 0
    const cb = catB.get(name) ?? 0
    totalA += ca
    totalB += cb
    if (cb - ca === 0) continue
    const parts: { name: string; a: number; b: number }[] = []
    let sa = 0
    let sb = 0
    for (const cell of cells.values()) {
      if (cell.category !== name) continue
      parts.push({ name: display(cell.key), a: cell.a, b: cell.b })
      sa += cell.a
      sb += cell.b
    }
    // Whatever the rows do not explain (the card payments the card rows don't cover) is one merchant
    if (ca - sa !== 0 || cb - sb !== 0) parts.push({ name: CARD_REMAINDER_MERCHANT, a: ca - sa, b: cb - sb })
    // Spellings can merge: two keys never share a display here, but fold equal names anyway
    const merged = new Map<string, { name: string; a: number; b: number }>()
    for (const p of parts) {
      const m = merged.get(p.name)
      if (m) { m.a += p.a; m.b += p.b } else merged.set(p.name, { ...p })
    }
    const ranked = [...merged.values()]
      .filter(p => p.b - p.a !== 0)
      .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a) || x.name.localeCompare(y.name))
    const top = ranked.slice(0, MERCHANTS_PER_CATEGORY)
    const shown = top.reduce((s, p) => s + (p.b - p.a), 0)
    categories.push({
      name,
      a: fromAgorot(ca),
      b: fromAgorot(cb),
      delta: fromAgorot(cb - ca),
      merchants: top.map(p => ({ name: p.name, a: fromAgorot(p.a), b: fromAgorot(p.b), delta: fromAgorot(p.b - p.a) })),
      other: fromAgorot(cb - ca - shown),
    })
  }
  categories.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.name.localeCompare(y.name))

  const delta = totalB - totalA
  const sumOfCategoryDeltas = categories.reduce((s, c) => s + toAgorot(c.delta), 0)
  if (sumOfCategoryDeltas !== delta) throw new Error('compare_periods: category deltas do not add up to the delta')

  // Annotations
  type Ann = Comparison['annotations'][number] & { abs: number }
  const anns: Ann[] = []
  const push = (kind: AnnotationKind, category: string, key: string, amount: number, date?: string) =>
    anns.push({ kind, category, merchant: display(key), amount: fromAgorot(amount), ...(date ? { date } : {}), abs: Math.abs(amount) })
  for (const cell of cells.values()) {
    if (cell.category === CARD_ITEM_NAME || cell.cardPayment) continue
    let explained = false
    if (cell.bInstRows > 0 && cell.aInstRows === 0) { push('installment_started', cell.category, cell.key, cell.bInst); explained = true }
    else if (cell.aInstRows > 0 && cell.bInstRows === 0) { push('installment_ended', cell.category, cell.key, cell.aInst); explained = true }
    if (explained) continue
    if (cell.bRows > 0 && cell.aRows === 0 && cell.b >= NEW_OR_GONE_MIN) push('new_merchant', cell.category, cell.key, cell.b)
    if (cell.aRows > 0 && cell.bRows === 0 && cell.a >= NEW_OR_GONE_MIN) push('gone_merchant', cell.category, cell.key, cell.a)
  }
  const prior = new Map<string, number[]>()
  for (const l of inA) if (l.amount > 0) prior.set(l.key, [...(prior.get(l.key) ?? []), l.amount])
  const everInA = new Set(inA.map(l => l.key))
  const oneOffs = inB
    .filter(l => l.category !== CARD_ITEM_NAME && !l.cardPayment && l.amount >= ONE_OFF_MIN)
    .filter(l => {
      if (!everInA.has(l.key)) return true
      const before = prior.get(l.key)
      return !before?.length || l.amount >= ONE_OFF_FACTOR * median(before)
    })
    .sort((x, y) => y.amount - x.amount || x.date.localeCompare(y.date) || x.key.localeCompare(y.key))
    .slice(0, ONE_OFF_CAP)
  for (const l of oneOffs) push('large_one_off', l.category, l.key, l.amount, l.date)
  anns.sort((x, y) => y.abs - x.abs || x.kind.localeCompare(y.kind) || x.merchant.localeCompare(y.merchant))
  const annotations = anns.slice(0, MAX_ANNOTATIONS).map(({ abs: _abs, ...rest }) => rest)

  const notes: string[] = []
  if (kind === 'income' && scope === 'cards') notes.push('Cards have no income, so there is nothing to compare')
  else {
    if (!inA.length && !catA.size) notes.push(`Period A (${a.from} to ${a.to}) has no rows in this scope: every merchant in period B counts as new`)
    if (!inB.length && !catB.size) notes.push(`Period B (${b.from} to ${b.to}) has no rows in this scope: every merchant in period A counts as gone`)
  }

  return {
    scope,
    kind,
    a: { from: a.from, to: a.to, total: fromAgorot(totalA) },
    b: { from: b.from, to: b.to, total: fromAgorot(totalB) },
    delta: fromAgorot(delta),
    deltaMeaning: 'b minus a',
    categories,
    annotations,
    check: { sumOfCategoryDeltas: fromAgorot(sumOfCategoryDeltas), equalsDelta: true },
    notes,
  }
}
