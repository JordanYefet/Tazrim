import { describe, expect, it } from 'vitest'
import { dayHeader, groupByDay, groupsByDay, sortRows } from '../row-sort'

const rows = [
  { id: 'a', date: '2026-12-20', description: 'שופרסל', amount: 120 },
  { id: 'b', date: '2026-12-20', description: 'משכורת', amount: -9000 },
  { id: 'c', date: '2026-12-18', description: 'אלקטרה', amount: 450 },
]

describe('sortRows (ENG-168)', () => {
  it('keeps the page order for newest first and reverses days for oldest first', () => {
    expect(sortRows(rows, 'date-desc').map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(sortRows(rows, 'date-asc').map(r => r.id)).toEqual(['c', 'a', 'b'])
  })

  it('sorts by the size of the amount, in or out', () => {
    expect(sortRows(rows, 'amount-desc').map(r => r.id)).toEqual(['b', 'c', 'a'])
    expect(sortRows(rows, 'amount-asc').map(r => r.id)).toEqual(['a', 'c', 'b'])
  })

  it('sorts by name in Hebrew order', () => {
    expect(sortRows(rows, 'name').map(r => r.id)).toEqual(['c', 'b', 'a'])
  })

  it('groups by day only in the date orders', () => {
    expect(groupsByDay('date-desc')).toBe(true)
    expect(groupsByDay('amount-desc')).toBe(false)
    expect(groupByDay(rows).map(g => [g.day, g.rows.length])).toEqual([['2026-12-20', 2], ['2026-12-18', 1]])
  })
})

describe('dayHeader', () => {
  const now = new Date(2026, 11, 22, 10)
  it('names today, yesterday and other days', () => {
    expect(dayHeader('2026-12-22', now)).toBe('היום · 22 בדצמבר')
    expect(dayHeader('2026-12-21', now)).toBe('אתמול · 21 בדצמבר')
    expect(dayHeader('2026-12-18', now)).toBe('יום שישי · 18 בדצמבר')
    expect(dayHeader('2025-11-30', now)).toBe('יום ראשון · 30 בנובמבר 2025')
  })
})
