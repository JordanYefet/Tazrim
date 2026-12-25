/**
 * The transaction lists' order (ENG-168): by date (grouped by day, as the iPhone app's lists) or, with the sort
 * button, by amount or by name (one flat list: day headers mean nothing then). Sorting is stable, so rows that tie
 * keep the page's own order (newest first).
 */
export type RowSort = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'name'

export const ROW_SORTS: readonly { key: RowSort; label: string }[] = [
  { key: 'date-desc', label: 'תאריך: מהחדש לישן' },
  { key: 'date-asc', label: 'תאריך: מהישן לחדש' },
  { key: 'amount-desc', label: 'סכום: מהגבוה לנמוך' },
  { key: 'amount-asc', label: 'סכום: מהנמוך לגבוה' },
  { key: 'name', label: 'שם: א׳ עד ת׳' },
]

export const DEFAULT_ROW_SORT: RowSort = 'date-desc'

/** Day headers belong only to the date orders */
export function groupsByDay(sort: RowSort): boolean {
  return sort === 'date-desc' || sort === 'date-asc'
}

export interface SortableRow {
  /** The row's day, YYYY-MM-DD */
  date: string
  description: string
  /** Positive = money out, negative = money in; sorted by size either way */
  amount: number
}

/** The rows in `sort` order. `date-desc` keeps the given order (the page's, newest first). */
export function sortRows<T extends SortableRow>(rows: readonly T[], sort: RowSort): T[] {
  const indexed = rows.map((r, i) => ({ r, i }))
  const by = (cmp: (a: T, b: T) => number) =>
    indexed.sort((a, b) => cmp(a.r, b.r) || a.i - b.i).map(x => x.r)
  switch (sort) {
    case 'date-desc':
      return by((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    case 'date-asc':
      return by((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    case 'amount-desc':
      return by((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    case 'amount-asc':
      return by((a, b) => Math.abs(a.amount) - Math.abs(b.amount))
    case 'name':
      return by((a, b) => a.description.localeCompare(b.description, 'he'))
  }
}

/** Consecutive rows of one day, in order */
export function groupByDay<T extends { date: string }>(rows: readonly T[]): { day: string; rows: T[] }[] {
  const groups: { day: string; rows: T[] }[] = []
  for (const r of rows) {
    const last = groups[groups.length - 1]
    if (last && last.day === r.date) last.rows.push(r)
    else groups.push({ day: r.date, rows: [r] })
  }
  return groups
}

const WEEKDAYS = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת']
const MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר']

/** A day header, as the iPhone app writes it: "היום · 30 בנובמבר", "אתמול · …", else the weekday; the year only when it isn't this one */
export function dayHeader(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diff = Math.round((today.getTime() - date.getTime()) / 86_400_000)
  const name = diff === 0 ? 'היום' : diff === 1 ? 'אתמול' : WEEKDAYS[date.getDay()]
  const year = y === now.getFullYear() ? '' : ` ${y}`
  return `${name} · ${d} ${MONTHS[m - 1]}${year}`
}
