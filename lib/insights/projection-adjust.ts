/**
 * What-if adjustments of the forecast (ENG-82). Pure helpers that projectBalance calls inside its
 * month loop. With no adjustments every helper is a no-op, so the forecast stays what it was.
 */

export interface ProjectionAdd {
  name: string
  direction: 'in' | 'out'
  /** per month */
  monthly: number
  /** YYYY-MM-DD: counts from this date's month on (the next month when it is on or before the start date) */
  from: string
  /** YYYY-MM-DD: the last month it counts in */
  to?: string
  /** a source key (`income:<category>`, `expense:<category>`, `series:<key>`) whose history-based amount it takes over */
  replaces?: string
}

export interface ProjectionOneOff {
  name: string
  direction: 'in' | 'out'
  amount: number
  /** YYYY-MM-DD */
  date: string
}

export interface ProjectionAdjustments {
  /** 3..24, default WINDOW_MONTHS */
  windowMonths?: number
  add?: ProjectionAdd[]
  oneOff?: ProjectionOneOff[]
  /** source keys left out from the start */
  drop?: string[]
}

export interface AdjustContext {
  /** the latest data month, YYYY-MM */
  last: string
  /** the latest data date, YYYY-MM-DD */
  startDate: string
}

const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** The month an adjustment starts to count in: data already holds the start date's month so far */
function startMonth(from: string, ctx: AdjustContext): string {
  return from <= ctx.startDate ? nextMonth(ctx.last) : from.slice(0, 7)
}

function counts(a: ProjectionAdd, month: string, ctx: AdjustContext): boolean {
  return month >= startMonth(a.from, ctx) && (!a.to || month <= a.to.slice(0, 7))
}

/**
 * Source keys left out of a month: the dropped ones, and those an active add replaces.
 * A replace holds only within the add's from..to span: after `to` the source's history-based
 * amount returns (the tool says so in a note).
 */
export function excludedKeys(adjust: ProjectionAdjustments | undefined, month: string, ctx: AdjustContext): Set<string> {
  const out = new Set<string>(adjust?.drop ?? [])
  for (const a of adjust?.add ?? []) if (a.replaces && counts(a, month, ctx)) out.add(a.replaces)
  return out
}

/** What the adds and one-offs put into a month, by direction */
export function addedFlows(adjust: ProjectionAdjustments | undefined, month: string, ctx: AdjustContext) {
  const out = { in: [] as [string, number][], out: [] as [string, number][] }
  for (const a of adjust?.add ?? []) if (counts(a, month, ctx)) out[a.direction].push([a.name, a.monthly])
  for (const o of adjust?.oneOff ?? []) if (o.date > ctx.startDate && o.date.slice(0, 7) === month) out[o.direction].push([o.name, o.amount])
  return out
}

/** The usual everyday amounts without the left-out categories (the same object when nothing is left out) */
export function withoutExcluded<U extends { income: Record<string, number>; expense: Record<string, number> }>(usual: U, excluded: Set<string>): U {
  if (excluded.size === 0) return usual
  const keep = (r: Record<string, number>, prefix: string) =>
    Object.fromEntries(Object.entries(r).filter(([category]) => !excluded.has(`${prefix}:${category}`)))
  return { ...usual, income: keep(usual.income, 'income'), expense: keep(usual.expense, 'expense') }
}
