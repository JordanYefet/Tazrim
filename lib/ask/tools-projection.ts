/** Tool functions over the forecast (ENG-82): its assumptions, and recomputing it with what-ifs. Read only, nothing is saved. */
import { loadProjectionInput } from '@/lib/db/projection'
import {
  MIN_MONTHS,
  WINDOW_MONTHS,
  addMonths,
  monthKey,
  projectBalance,
  projectedSeries,
  type Projection,
  type ProjectedMonth,
  type ProjectionAdjustments,
  type ProjectionInput,
} from '@/lib/insights/projection'
import { maskCardDigits, maskLongNumbers } from './redact'
import { cardLastFours } from './rows'
import { assertDate } from './tools-lists'
import { AskInputError, assertMonth, fromAgorot, monthIndex, toAgorot } from './types'

export const SOURCES_CAP = 100
export const RECURRING_CAP = 100
const KEYS_SHOWN = 60
const HISTORY_MIN = MIN_MONTHS
const HISTORY_MAX = WINDOW_MONTHS

const money = (x: number) => fromAgorot(toAgorot(x))
type Ready = Extract<Projection, { insufficient: false }>

/** `today` is for tests; the adapter never passes it */
export interface ToolOptions {
  today?: Date
}

export interface Add {
  name: string
  monthly: number
  from: string
  to?: string
  replaces?: string
}
export interface OneOff {
  name: string
  amount: number
  date: string
  direction: 'in' | 'out'
}
export interface WhatIfInput {
  history_from?: string
  history_months?: number
  add_income?: Add[]
  add_expense?: Add[]
  one_off?: OneOff[]
  drop_series?: string[]
  target_month?: string
}

interface Source {
  key: string
  name: string
  kind: 'everyday' | 'recurring' | 'card'
  direction: 'in' | 'out'
  monthlyAmount: number
  monthsSeen: number | null
  windowMonths: number
}

const insufficient = (completeMonths: number, extra: string[] = []) => ({
  insufficient: true as const,
  completeMonths,
  notes: [
    `Too little history to project: ${completeMonths} complete month${completeMonths === 1 ? '' : 's'} of bank data, at least ${MIN_MONTHS} are needed`,
    ...extra,
  ],
})

/** Distinct window months holding one of the series' rows; null when the series has no known rows */
function seriesMonthsSeen(input: ProjectionInput, ids: string[], from: string, to: string): number | null {
  if (ids.length === 0) return null
  const wanted = new Set(ids)
  const months = new Set<string>()
  for (const r of input.bank) if (wanted.has(r.id)) months.add(monthKey(r.date))
  for (const c of input.cards) if (wanted.has(c.id)) months.add(monthKey(c.billingDate))
  return [...months].filter(m => m >= from && m <= to).length
}

function sourcesOf(input: ProjectionInput, p: Ready, lastFours: string[] = []): Source[] {
  const tidy = (text: string) => maskLongNumbers(maskCardDigits(text, lastFours))
  const window = p.window
  const byKey = new Map(input.series.map(s => [`series:${s.key}`, s]))
  const out: Source[] = p.items.map(i => {
    let monthsSeen: number | null = null
    if (i.key.startsWith('income:')) monthsSeen = p.seen.income[i.key.slice(7)] ?? 0
    else if (i.key.startsWith('expense:')) monthsSeen = p.seen.expense[i.key.slice(8)] ?? 0
    else if (i.key.startsWith('series:')) monthsSeen = seriesMonthsSeen(input, byKey.get(i.key)?.transactionIds ?? [], window.from, window.to)
    return {
      key: i.key,
      name: tidy(i.name),
      kind: i.kind,
      direction: i.direction,
      monthlyAmount: money(i.monthlyAmount),
      monthsSeen,
      windowMonths: window.months,
    }
  })
  // A category seen in under half the window has a median of 0 and no item, yet it is a real source
  // (an interrupted salary): list it with monthlyAmount 0 so it can be noted, replaced or dropped
  const listed = new Set(out.map(s => s.key))
  for (const [direction, seen] of [['in', p.seen.income], ['out', p.seen.expense]] as const) {
    for (const [category, n] of Object.entries(seen)) {
      const key = `${direction === 'in' ? 'income' : 'expense'}:${category}`
      if (listed.has(key)) continue
      out.push({ key, name: maskLongNumbers(category), kind: 'everyday', direction, monthlyAmount: 0, monthsSeen: n, windowMonths: window.months })
    }
  }
  return out
}

/** The month with the lowest expected balance (ties: the earliest) */
function lowPointOf(months: ProjectedMonth[]) {
  let low = months[0]
  for (const m of months) if (m.expected < low.expected) low = m
  return { month: low.month, expected: money(low.expected), low: money(low.low) }
}

/** The forecast with nothing adjusted, or the reason there is none */
async function baselineOf(opts: ToolOptions): Promise<{ input: ProjectionInput; p: Ready } | ReturnType<typeof insufficient>> {
  const { input } = await loadProjectionInput({ today: opts.today })
  if (!input) return insufficient(0)
  const p = projectBalance(input)
  if (p.insufficient) return insufficient(p.completeMonths)
  if (p.months.length === 0) return insufficient(p.window.months, ['The latest data is more than a year ahead of today, so there is no forecast horizon'])
  return { input, p }
}

export async function getProjectionTool(opts: ToolOptions = {}) {
  const base = await baselineOf(opts)
  if ('insufficient' in base) return base
  const { input, p } = base
  const window = p.window
  const lastFours = await cardLastFours()
  const all = sourcesOf(input, p, lastFours).sort((a, b) => b.monthlyAmount - a.monthlyAmount)
  // The cap never cuts an income source or one seen in only some of the window months: those are what the user is asked about
  const mustKeep = (s: Source) => s.direction === 'in' || (s.monthsSeen !== null && s.monthsSeen < s.windowMonths - 2)
  const room = Math.max(0, SOURCES_CAP - all.filter(mustKeep).length)
  let taken = 0
  const sources = all.filter(s => mustKeep(s) || taken++ < room)
  const recurringAll = projectedSeries(input.series)
  const recurring = recurringAll.slice(0, RECURRING_CAP).map(s => ({
    key: `series:${s.key}`,
    name: maskLongNumbers(maskCardDigits(s.name, lastFours)),
    cadence: s.cadence,
    monthlyAmount: money(s.monthlyAmount),
    nextDate: s.nextDate,
  }))
  const notes = [
    `Everyday amounts are the monthly median of the ${window.months} complete months from ${window.from} to ${window.to}`,
    'The first row is the latest data month, counting only what is still to come in it; months already past today are projected too',
    'Source keys can be used with project_what_if: replaces and drop_series',
    'To test a planned expense or an income change, call project_what_if; do not subtract or add amounts to these balances yourself.',
  ]
  for (const s of all) {
    if (s.direction === 'in' && s.kind === 'everyday' && s.monthsSeen !== null && s.monthsSeen < s.windowMonths - 2) {
      notes.push(
        `Income source '${s.name}' appeared in only ${s.monthsSeen} of ${s.windowMonths} months: if it stopped and started again, ask the user and use project_what_if with replaces`
      )
    }
  }
  const truncated = all.length > sources.length || recurringAll.length > recurring.length
  if (truncated) notes.push(`Showing the largest ${sources.length} of ${all.length} sources and ${recurring.length} of ${recurringAll.length} recurring items`)
  return {
    start: { balance: money(p.start.balance), date: p.start.date },
    months: p.months.map(m => ({ month: m.month, income: money(m.income), expense: money(m.expense), expected: money(m.expected), low: money(m.low), tight: m.tight })),
    lowPoint: lowPointOf(p.months),
    tight: p.tight.map(m => m.month),
    cushion: money(p.cushion),
    assumptions: { window, seasonal: p.seasonal, sources, recurring },
    truncated,
    notes,
  }
}

function assertAmount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new AskInputError(`${field} must be a number of zero or more (got ${JSON.stringify(value)})`)
  }
  return value
}

function assertName(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new AskInputError(`${field} needs a name`)
  return value.trim()
}

function checkKey(key: unknown, valid: string[], field: string): string {
  if (key === 'card') {
    throw new AskInputError(`${field}: "card" cannot be dropped or replaced; the card spending follows the bank's card payments`)
  }
  if (typeof key !== 'string' || !valid.includes(key)) {
    const shown = valid.slice(0, KEYS_SHOWN).join(', ')
    const more = valid.length > KEYS_SHOWN ? ` (and ${valid.length - KEYS_SHOWN} more)` : ''
    throw new AskInputError(`${field}: unknown source key ${JSON.stringify(key)}. Valid keys: ${shown}${more}. Call get_projection to see them.`)
  }
  return key
}

export async function projectWhatIfTool(input: WhatIfInput, opts: ToolOptions = {}) {
  if (input.history_from !== undefined && input.history_months !== undefined) {
    throw new AskInputError('give history_from or history_months, not both')
  }
  const historyFrom = input.history_from === undefined ? undefined : assertDate(input.history_from, 'history_from')
  let historyMonths: number | undefined
  if (input.history_months !== undefined) {
    const n = input.history_months
    if (!Number.isInteger(n) || n < HISTORY_MIN || n > HISTORY_MAX) {
      throw new AskInputError(`history_months must be a whole number from ${HISTORY_MIN} to ${HISTORY_MAX} (got ${JSON.stringify(n)})`)
    }
    historyMonths = n
  }
  const target = input.target_month === undefined ? undefined : assertMonth(input.target_month, 'target_month')

  const parseAdds = (list: Add[] | undefined, field: string, direction: 'in' | 'out') =>
    (list ?? []).map((a, i) => {
      const where = `${field}[${i}]`
      const from = assertDate(a.from, `${where}.from`)
      const to = a.to === undefined ? undefined : assertDate(a.to, `${where}.to`)
      if (to && to < from) throw new AskInputError(`${where}: to (${to}) is before from (${from})`)
      return { name: assertName(a.name, `${where}.name`), direction, monthly: assertAmount(a.monthly, `${where}.monthly`), from, to, replaces: a.replaces }
    })
  const addIn = parseAdds(input.add_income, 'add_income', 'in')
  const addOut = parseAdds(input.add_expense, 'add_expense', 'out')
  const oneOff = (input.one_off ?? []).map((o, i) => {
    const where = `one_off[${i}]`
    if (o.direction !== 'in' && o.direction !== 'out') throw new AskInputError(`${where}.direction must be "in" or "out"`)
    return { name: assertName(o.name, `${where}.name`), direction: o.direction, amount: assertAmount(o.amount, `${where}.amount`), date: assertDate(o.date, `${where}.date`) }
  })

  const loaded = await baselineOf(opts)
  if ('insufficient' in loaded) return loaded
  const { input: base, p: baseline } = loaded

  // Keys come from the baseline's own sources: income ones for added income, spending ones for added expenses
  const sources = sourcesOf(base, baseline).filter(s => s.key !== 'card')
  const keysFor = (direction: 'in' | 'out') => sources.filter(s => s.direction === direction).map(s => s.key)
  for (const a of addIn) if (a.replaces !== undefined) checkKey(a.replaces, keysFor('in'), 'add_income.replaces')
  for (const a of addOut) if (a.replaces !== undefined) checkKey(a.replaces, keysFor('out'), 'add_expense.replaces')
  const drop = (input.drop_series ?? []).map(k => checkKey(k, sources.map(s => s.key), 'drop_series'))

  const notes: string[] = []
  const startDate = baseline.start.date
  const lastMonth = monthKey(startDate)
  let windowMonths: number | undefined = historyMonths
  if (historyFrom) {
    const whole = monthIndex(lastMonth) - monthIndex(monthKey(historyFrom))
    windowMonths = Math.min(HISTORY_MAX, Math.max(HISTORY_MIN, whole))
    if (windowMonths !== whole) notes.push(`history_from ${historyFrom} is ${whole} months before the latest data; the window is kept between ${HISTORY_MIN} and ${HISTORY_MAX} months, so ${windowMonths} were used`)
  }

  const horizonEnd = baseline.months[baseline.months.length - 1].month
  for (const o of oneOff) {
    if (o.date <= startDate) notes.push(`One-off '${o.name}' (${o.date}) is on or before the latest data (${startDate}), which already holds it: ignored`)
    else if (monthKey(o.date) > horizonEnd) notes.push(`One-off '${o.name}' (${o.date}) is after the forecast ends (${horizonEnd}): ignored`)
  }
  for (const a of [...addIn, ...addOut]) {
    const first = a.from <= startDate ? addMonths(lastMonth, 1) : monthKey(a.from)
    if (a.to && monthKey(a.to) < first) notes.push(`'${a.name}' ends ${a.to}, before it can count (the first month it can count in is ${first}): ignored`)
    else if (first > horizonEnd) notes.push(`'${a.name}' starts after the forecast ends (${horizonEnd}): ignored`)
    else if (a.from <= startDate) notes.push(`'${a.name}' starts on ${a.from}, on or before the latest data (${startDate}): it counts from ${first}`)
    if (a.replaces && a.to) notes.push(`'${a.name}' replaces ${a.replaces} only until ${monthKey(a.to)}: after that month the source's history-based amount returns`)
  }

  const adjust: ProjectionAdjustments = {
    ...(windowMonths !== undefined ? { windowMonths } : {}),
    add: [...addIn, ...addOut],
    oneOff,
    drop,
  }
  const scenario = projectBalance({ ...base, adjust })
  if (scenario.insufficient) return insufficient(scenario.completeMonths, notes)

  if (scenario.window && baseline.window && scenario.window.months !== baseline.window.months) {
    notes.push(`Everyday amounts in the scenario come from ${scenario.window.months} months (${scenario.window.from} to ${scenario.window.to}) instead of ${baseline.window.months}`)
  }
  if (baseline.seasonal !== scenario.seasonal) {
    notes.push(scenario.seasonal ? "The scenario follows each calendar month's own season" : 'The shorter history is under a year, so the scenario no longer follows seasons')
  }
  if (target && !baseline.months.some(m => m.month === target)) {
    notes.push(`target_month ${target} is outside the forecast (${baseline.months[0].month} to ${horizonEnd})`)
  }
  notes.push('Nothing was saved: this is a recomputation of the forecast with your adjustments')

  const summary = (p: Ready) => {
    const row = target ? p.months.find(m => m.month === target) : undefined
    const last = p.months[p.months.length - 1]
    return {
      lowPoint: lowPointOf(p.months),
      ...(row ? { atTarget: { month: row.month, expected: money(row.expected), low: money(row.low) } } : {}),
      end: { month: last.month, expected: money(last.expected) },
      tight: p.tight.map(m => m.month),
    }
  }
  const baselineTight = new Set(baseline.tight.map(m => m.month))
  const baseExpected = new Map(baseline.months.map(m => [m.month, m.expected]))
  return {
    baseline: summary(baseline),
    scenario: summary(scenario),
    months: scenario.months.map(m => ({
      month: m.month,
      baselineExpected: money(baseExpected.get(m.month) ?? 0),
      scenarioExpected: money(m.expected),
      scenarioLow: money(m.low),
      tight: m.tight,
    })),
    newlyTight: scenario.tight.map(m => m.month).filter(m => !baselineTight.has(m)),
    notes,
  }
}
