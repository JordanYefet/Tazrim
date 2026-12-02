import { describe, expect, it } from 'vitest'
import { projectBalance, type BankFlowRow, type ProjectionInput, type ProjectionSeries } from '../projection'

// Made-up rows only. Eight months of data (2029-11…2030-06), latest row 2030-06-30; the window is the months before the latest one.
const DATA = ['2029-11', '2029-12', '2030-01', '2030-02', '2030-03', '2030-04', '2030-05', '2030-06']
let n = 0
const row = (date: string, over: Partial<BankFlowRow> = {}): BankFlowRow => ({
  id: `b${++n}`, date, debit: 0, credit: 0, category: null, isCardPayment: false, ...over,
})
const insurance = DATA.map(m => row(`${m}-10`, { debit: 500, category: 'ביטוח' }))
const rec: ProjectionSeries = {
  key: 'insure', name: 'INSURECO', source: 'bank', cadence: 'monthly', latestAmount: 500, monthlyAmount: 500,
  nextDate: '2030-07-10', active: true, dismissed: false, isCardPayment: false, isInstallment: false,
  transactionIds: insurance.map(r => r.id), category: 'ביטוח',
}
// The salary was a 4500 benefit for four months, then 9000: the 7-month window median is 4500, the 6-month one 6750
const salary = DATA.map((m, i) => row(`${m}-01`, { credit: i < 4 ? 4500 : 9000, category: 'משכורת' }))
const base = (): ProjectionInput => ({
  today: '2030-07-05',
  cushion: 0,
  start: { balance: 20000, date: '2030-06-30' },
  bank: [
    ...insurance,
    ...salary,
    ...DATA.map(m => row(`${m}-12`, { debit: 3000, category: 'שכירות' })),
    ...DATA.map(m => row(`${m}-20`, { credit: 1000, category: 'החזרים' })),
  ],
  cards: [],
  series: [rec],
  past: [],
})
const project = (adjust?: ProjectionInput['adjust']) => {
  const p = projectBalance({ ...base(), adjust })
  if (p.insufficient) throw new Error('insufficient')
  return p
}
const byMonth = (p: ReturnType<typeof project>) => Object.fromEntries(p.months.map(m => [m.month, m]))
const r2 = (x: number) => Math.round(x * 100) / 100

describe('no adjustments', () => {
  it('an empty adjust is the same projection as none', () => {
    expect(projectBalance({ ...base(), adjust: {} })).toEqual(projectBalance(base()))
  })

  it('reports the window and how many months each category appeared in', () => {
    const p = project()
    expect(p.window).toEqual({ months: 7, from: '2029-11', to: '2030-05' })
    expect(p.seen?.income).toEqual({ משכורת: 7, החזרים: 7 })
    expect(p.seen?.expense).toEqual({ שכירות: 7 })
  })
})

describe('add with replaces', () => {
  it('swaps the diluted median for the new amount: income rises by new − old, earlier months unchanged', () => {
    const plain = byMonth(project())
    const adj = byMonth(project({ add: [{ name: 'Salary back', direction: 'in', monthly: 12000, from: '2030-09-01', replaces: 'income:משכורת' }] }))
    expect(plain['2030-08'].income).toBe(5500) // 4500 salary + 1000 refunds
    expect(adj['2030-08'].income).toBe(5500)
    expect(adj['2030-09'].income).toBe(r2(plain['2030-09'].income + 12000 - 4500))
    expect(adj['2031-03'].income).toBe(13000)
  })

  it('the same add without replaces simply adds', () => {
    const plain = byMonth(project())
    const adj = byMonth(project({ add: [{ name: 'Extra', direction: 'in', monthly: 12000, from: '2030-09-01' }] }))
    expect(adj['2030-08'].income).toBe(plain['2030-08'].income)
    expect(adj['2030-09'].income).toBe(r2(plain['2030-09'].income + 12000))
  })

  it('an added expense joins that month\'s categories under its own name and ends with `to`', () => {
    const adj = byMonth(project({ add: [{ name: 'Nursery', direction: 'out', monthly: 2000, from: '2030-08-15', to: '2030-10-31' }] }))
    expect(adj['2030-07'].categories?.some(c => c.name === 'Nursery')).toBe(false)
    expect(adj['2030-08'].categories?.find(c => c.name === 'Nursery')?.monthlyAmount).toBe(2000)
    expect(adj['2030-10'].categories?.find(c => c.name === 'Nursery')?.monthlyAmount).toBe(2000)
    expect(adj['2030-11'].categories?.some(c => c.name === 'Nursery')).toBe(false)
    expect(adj['2030-08'].expense).toBe(r2(byMonth(project())['2030-08'].expense + 2000))
  })

  it('an add dated on or before the start date leaves the first row alone and counts from the next month', () => {
    const plain = byMonth(project())
    const adj = byMonth(project({ add: [{ name: 'Raise', direction: 'in', monthly: 1000, from: '2030-06-10' }] }))
    expect(adj['2030-06']).toEqual(plain['2030-06'])
    expect(adj['2030-07'].income).toBe(r2(plain['2030-07'].income + 1000))
  })

  it('a replace dated before the start date takes over from the next month too', () => {
    const adj = byMonth(project({ add: [{ name: 'Salary', direction: 'in', monthly: 9000, from: '2030-06-01', replaces: 'income:משכורת' }] }))
    const plain = byMonth(project())
    expect(adj['2030-06'].income).toBe(plain['2030-06'].income)
    expect(adj['2030-07'].income).toBe(10000)
  })
})

describe('one-offs', () => {
  it('a one-off out lowers every month from its month on and moves the low point', () => {
    const plain = project()
    const adj = project({ oneOff: [{ name: 'Paris', direction: 'out', amount: 20000, date: '2030-08-10' }] })
    const a = byMonth(adj)
    const b = byMonth(plain)
    expect(a['2030-07'].expected).toBe(b['2030-07'].expected)
    for (const m of ['2030-08', '2030-09', '2031-07']) expect(a[m].expected).toBe(r2(b[m].expected - 20000))
    expect(a['2030-08'].categories?.find(c => c.name === 'Paris')?.monthlyAmount).toBe(20000)
    expect(a['2030-09'].categories?.some(c => c.name === 'Paris')).toBe(false)
    const low = (p: ReturnType<typeof project>) => p.months.reduce((x, y) => (y.expected < x.expected ? y : x)).month
    expect(low(adj)).not.toBe(low(plain))
  })

  it('a one-off dated on or before the start date changes nothing', () => {
    expect(project({ oneOff: [{ name: 'Old', direction: 'out', amount: 20000, date: '2030-06-15' }] })).toEqual(project())
  })

  it('a one-off in counts as income in its month', () => {
    const a = byMonth(project({ oneOff: [{ name: 'Gift', direction: 'in', amount: 700, date: '2030-09-01' }] }))
    expect(a['2030-09'].income).toBe(r2(byMonth(project())['2030-09'].income + 700))
  })
})

describe('drop and window', () => {
  it('drop of a series key removes its hits', () => {
    const plain = byMonth(project())
    const adj = byMonth(project({ drop: ['series:insure'] }))
    for (const m of ['2030-07', '2030-12']) expect(adj[m].expense).toBe(r2(plain[m].expense - 500))
  })

  it('drop of an everyday key leaves that category out of every month, the first row included', () => {
    const adj = byMonth(project({ drop: ['expense:שכירות'] }))
    const plain = byMonth(project())
    expect(adj['2030-07'].expense).toBe(r2(plain['2030-07'].expense - 3000))
    expect(adj['2030-06'].expense).toBeLessThanOrEqual(plain['2030-06'].expense)
  })

  it('windowMonths changes the medians', () => {
    const six = byMonth(project({ windowMonths: 6 }))
    expect(six['2030-08'].income).toBe(7750)
    expect(project({ windowMonths: 6 }).window).toEqual({ months: 6, from: '2029-12', to: '2030-05' })
  })
})

describe('interrupted income (seen in under half the window)', () => {
  // Window months 2029-11…2030-05 (7): a 6000 salary only in the last two of them, so its median is 0
  const interrupted = (months: string[]): ProjectionInput => ({
    ...base(),
    bank: [
      ...base().bank.filter(r => r.category !== 'משכורת'),
      ...DATA.filter(m => months.includes(m)).map(m => row(`${m}-01`, { credit: 6000, category: 'משכורת' })),
    ],
  })

  it('has no median, but is counted as seen; replaces then adds exactly the new amount', () => {
    const input = interrupted(['2030-04', '2030-05'])
    const plain = projectBalance(input)
    const adj = projectBalance({ ...input, adjust: { add: [{ name: 'Back', direction: 'in', monthly: 12000, from: '2030-09-01', replaces: 'income:משכורת' }] } })
    if (plain.insufficient || adj.insufficient) throw new Error('insufficient')
    expect(plain.items.some(i => i.key === 'income:משכורת')).toBe(false)
    expect(plain.seen.income['משכורת']).toBe(2)
    const at = (p: typeof plain, m: string) => p.months.find(x => x.month === m)!
    expect(at(adj, '2030-09').income).toBe(r2(at(plain, '2030-09').income + 12000))
  })

  it('seasonal: a non-zero same-month amount of the replaced category is removed from the add\'s month, no double count', () => {
    // 14 months of data, a salary in 2030-02 and 2029-02 only; February is seasonal-leaning toward it
    const months = Array.from({ length: 14 }, (_, i) => `${2029 + Math.floor((4 + i) / 12)}-${String(((4 + i) % 12) + 1).padStart(2, '0')}`)
    const rows = [
      ...months.map(m => row(`${m}-12`, { debit: 3000, category: 'שכירות' })),
      ...months.filter(m => m.endsWith('-02') || m === '2029-05').map(m => row(`${m}-01`, { credit: 6000, category: 'משכורת' })),
    ]
    const input: ProjectionInput = { today: '2030-06-05', cushion: 0, start: { balance: 20000, date: '2030-06-30' }, bank: rows, cards: [], series: [], past: [] }
    const plain = projectBalance(input)
    if (plain.insufficient) throw new Error('insufficient')
    expect(plain.seasonal).toBe(true)
    const feb = plain.months.find(m => m.month === '2031-02')!
    expect(feb.income).toBeGreaterThan(0)
    const adj = projectBalance({ ...input, adjust: { add: [{ name: 'Back', direction: 'in', monthly: 12000, from: '2031-02-01', replaces: 'income:משכורת' }] } })
    if (adj.insufficient) throw new Error('insufficient')
    expect(adj.months.find(m => m.month === '2031-02')!.income).toBe(12000)
    expect(adj.months.find(m => m.month === '2031-01')!.income).toBe(plain.months.find(m => m.month === '2031-01')!.income)
  })
})
