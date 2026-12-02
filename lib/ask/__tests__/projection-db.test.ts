// get_projection / project_what_if over a made-up database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import type { ParsedBankTransaction } from '@/lib/parsers/types'
import { AskInputError } from '../types'

let db: TestDb
let tools: typeof import('../tools-projection')
const today = new Date(2030, 6, 20)

const bt = (month: number, day: number, over: Partial<ParsedBankTransaction> = {}): ParsedBankTransaction => ({
  date: new Date(2030, month - 1, day),
  originalDescription: 'RENTCO',
  description: 'RENTCO',
  debit: 0,
  credit: 0,
  balance: 10000,
  note: 'private note',
  reference: 'REF123456',
  sourceFile: 'bank-test.xls',
  ...over,
})

beforeAll(async () => {
  db = createTestDb()
  usePrismaOn(db)
  const bank = await import('@/lib/db/bank')
  const rows: ParsedBankTransaction[] = []
  for (let m = 1; m <= 7; m++) rows.push(bt(m, 9, { debit: 4000 }))
  // The salary was missing for three months: the 6-month median is diluted to 4500
  for (let m = 4; m <= 7; m++) rows.push(bt(m, 1, { originalDescription: 'SALARYCO', description: 'SALARYCO', credit: 9000 }))
  // Seen in 2 of the 6 window months: its median is 0, yet it is a real source
  for (const m of [5, 6]) rows.push(bt(m, 15, { originalDescription: 'BONUSCO', description: 'BONUSCO', credit: 2000 }))
  await bank.upsertBankTransactions(rows, 'acct_leumi')
  db.exec(`UPDATE "BankTransaction" SET "category"='משכורת' WHERE "description"='SALARYCO'; UPDATE "BankTransaction" SET "category"='בונוס' WHERE "description"='BONUSCO'; UPDATE "BankTransaction" SET "category"='שכירות' WHERE "description"='RENTCO';`)
  tools = await import('../tools-projection')
})
afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

const counts = () => {
  const tables = db.query<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
  return Object.fromEntries(tables.map(t => [t.name, db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t.name}"`)[0].n]))
}

describe('get_projection', () => {
  it('returns the forecast with its assumptions and flags the interrupted income', async () => {
    const res = await tools.getProjectionTool({ today })
    if ('insufficient' in res) throw new Error('expected a projection')
    expect(res.months).toHaveLength(13)
    expect(res.months[0].month).toBe('2030-07')
    expect(res.lowPoint.expected).toBe(Math.min(...res.months.map(m => m.expected)))
    const salary = res.assumptions.sources.find(s => s.key === 'income:משכורת')
    expect(salary).toMatchObject({ kind: 'everyday', direction: 'in', monthlyAmount: 4500, monthsSeen: 3, windowMonths: 6 })
    expect(res.assumptions.window.months).toBe(6)
    expect(res.notes.some(n => n.includes("Income source 'משכורת' appeared in only 3 of 6 months") && n.includes('replaces'))).toBe(true)
    expect(res.truncated).toBe(false)
    expect(res.notes).toContain('To test a planned expense or an income change, call project_what_if; do not subtract or add amounts to these balances yourself.')
    expect(JSON.stringify(res)).not.toMatch(/private note|REF123456/)
    // RENTCO is a recurring series, with the stable key the what-if tool accepts
    expect(res.assumptions.recurring.map(r => r.name)).toEqual(['RENTCO'])
    expect(res.assumptions.sources.find(s => s.kind === 'recurring')).toMatchObject({ direction: 'out', monthlyAmount: 4000, monthsSeen: 6 })
  })
})

describe('project_what_if', () => {
  it('recomputes next to the baseline, takes salary over without double counting, and writes nothing', async () => {
    const before = counts()
    const res = await tools.projectWhatIfTool(
      {
        add_income: [{ name: 'Salary is back', monthly: 12000, from: '2030-10-01', replaces: 'income:משכורת' }],
        one_off: [{ name: 'Paris', amount: 60000, date: '2030-12-05', direction: 'out' }],
        target_month: '2030-12',
      },
      { today }
    )
    expect(counts()).toEqual(before)
    if ('insufficient' in res) throw new Error('expected a projection')
    const at = (m: string) => res.months.find(x => x.month === m)!
    expect(at('2030-09').scenarioExpected).toBe(at('2030-09').baselineExpected)
    expect(at('2030-10').scenarioExpected - at('2030-10').baselineExpected).toBe(7500)
    expect(at('2030-11').scenarioExpected - at('2030-11').baselineExpected).toBe(15000)
    expect(at('2030-12').scenarioExpected - at('2030-12').baselineExpected).toBe(15000 + 7500 - 60000)
    expect(res.baseline.tight).not.toContain('2030-12')
    expect(res.newlyTight).toContain('2030-12')
    expect(res.scenario.atTarget?.month).toBe('2030-12')
    expect(res.scenario.end.month).toBe(res.baseline.end.month)
    expect(res.scenario.lowPoint.expected).toBeLessThan(res.baseline.lowPoint.expected)
  })

  it('a shorter history window changes the medians', async () => {
    const res = await tools.projectWhatIfTool({ history_months: 3 }, { today })
    if ('insufficient' in res) throw new Error('expected a projection')
    const at = res.months.find(m => m.month === '2030-09')!
    expect(at.scenarioExpected).toBeGreaterThan(at.baselineExpected)
    expect(res.notes.some(n => n.includes('3 months'))).toBe(true)
  })

  it('drops a recurring series by the key get_projection gave, and a card-free what-if can replace it', async () => {
    const proj = await tools.getProjectionTool({ today })
    if ('insufficient' in proj) throw new Error('expected a projection')
    const key = proj.assumptions.recurring[0].key
    const dropped = await tools.projectWhatIfTool({ drop_series: [key] }, { today })
    if ('insufficient' in dropped) throw new Error('expected a projection')
    const m = dropped.months.find(x => x.month === '2030-09')!
    expect(m.scenarioExpected - m.baselineExpected).toBe(8000) // August and September rent no longer paid
    const swapped = await tools.projectWhatIfTool({ add_expense: [{ name: 'New flat', monthly: 5000, from: '2030-09-01', replaces: key }] }, { today })
    if ('insufficient' in swapped) throw new Error('expected a projection')
    const s = swapped.months.find(x => x.month === '2030-09')!
    expect(s.scenarioExpected - s.baselineExpected).toBe(4000 - 5000) // August still pays the old rent
  })

  it('lists an income seen in under half the window with amount 0, notes it, and accepts it in replaces', async () => {
    const proj = await tools.getProjectionTool({ today })
    if ('insufficient' in proj) throw new Error('expected a projection')
    expect(proj.assumptions.sources.find(s => s.key === 'income:בונוס')).toMatchObject({ monthlyAmount: 0, monthsSeen: 2, windowMonths: 6 })
    expect(proj.notes.some(n => n.includes("Income source 'בונוס' appeared in only 2 of 6 months"))).toBe(true)
    const res = await tools.projectWhatIfTool({ add_income: [{ name: 'Bonus now', monthly: 3000, from: '2030-09-01', replaces: 'income:בונוס' }] }, { today })
    if ('insufficient' in res) throw new Error('expected a projection')
    const m = res.months.find(x => x.month === '2030-09')!
    expect(m.scenarioExpected - m.baselineExpected).toBe(3000)
  })

  it('notes an add that never counts, and that a replace with an end date lets the history amount return', async () => {
    const res = await tools.projectWhatIfTool(
      {
        add_income: [
          { name: 'Gone', monthly: 1, from: '2030-07-02', to: '2030-07-30' },
          { name: 'Temp', monthly: 12000, from: '2030-09-01', to: '2030-10-31', replaces: 'income:משכורת' },
        ],
      },
      { today }
    )
    if ('insufficient' in res) throw new Error('expected a projection')
    expect(res.notes.some(n => n.includes("'Gone'") && n.includes('ignored'))).toBe(true)
    expect(res.notes.some(n => n.includes("'Gone'") && n.includes('counts from'))).toBe(false)
    expect(res.notes.some(n => n.includes("'Temp'") && n.includes('history-based amount returns'))).toBe(true)
  })

  it('unknown or forbidden keys are tool errors listing the valid keys', async () => {
    const err = await tools.projectWhatIfTool({ drop_series: ['income:nope'] }, { today }).catch(e => e)
    expect(err).toBeInstanceOf(AskInputError)
    expect(err.message).toContain('income:משכורת')
    const err2 = await tools
      .projectWhatIfTool({ add_income: [{ name: 'x', monthly: 1, from: '2030-09-01', replaces: 'expense:שכירות' }] }, { today })
      .catch(e => e)
    expect(err2).toBeInstanceOf(AskInputError)
    expect(err2.message).toContain('income:משכורת')
    await expect(tools.projectWhatIfTool({ drop_series: ['card'] }, { today })).rejects.toThrow(/card/)
  })

  it('bad input is an error; a one-off before the latest data is a note, not a silent no-op', async () => {
    await expect(tools.projectWhatIfTool({ history_months: 2 }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ history_months: 25 }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ target_month: '2030-13' }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ one_off: [{ name: 'x', amount: -5, date: '2030-09-01', direction: 'out' }] }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ add_expense: [{ name: 'x', monthly: -5, from: '2030-09-01' }] }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ add_expense: [{ name: 'x', monthly: 5, from: '2030-02-31' }] }, { today })).rejects.toBeInstanceOf(AskInputError)
    await expect(tools.projectWhatIfTool({ add_expense: [{ name: 'x', monthly: 5, from: '2030-09-01', to: '2030-08-01' }] }, { today })).rejects.toBeInstanceOf(AskInputError)
    const res = await tools.projectWhatIfTool({ one_off: [{ name: 'Old trip', amount: 9000, date: '2030-07-02', direction: 'out' }] }, { today })
    if ('insufficient' in res) throw new Error('expected a projection')
    expect(res.notes.some(n => n.includes("One-off 'Old trip'") && n.includes('ignored'))).toBe(true)
    expect(res.scenario.end.expected).toBe(res.baseline.end.expected)
  })
})
