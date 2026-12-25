'use client'

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid, Customized } from 'recharts'
import { useChartEntrance } from '@/hooks/use-chart-entrance'
import { useSearchParams } from 'next/navigation'
import { usePeriodNavigation } from '@/components/layout/period-context'
import { Suspense } from 'react'
import { EmptyMonthSlots, EmptyMonthTooltip, clickedMonth, isEmptyMonthPayload } from '@/components/ui/month-slots'
import { yearChartRows } from '@/lib/insights/chart-months'
import { formatCurrencyWhole } from '@/lib/utils/currency'
import { ChartFigure } from '@/components/ui/chart-figure'
import { describeSeriesSet, pointsOf } from '@/lib/a11y/chart-summary'
import { useTheme } from 'next-themes'
import { useChartAxes } from '@/hooks/use-chart-axes'
import { useStableData } from '@/hooks/use-stable-data'
import { accountPath } from '@/lib/accounts/routes'
import { ChartHeader, SECTION } from '@/components/accounts/page-parts'
import { toggleMonthQuery, withQueryString } from '@/lib/utils/month-param'

export interface SpendingSeries {
  /** Unique key (the card's account id) */
  key: string
  label: string
  /** CSS color, a CSS var so server and client markup match */
  color: string
  /** month (1-12) -> charged */
  data: Record<string, number>
  /** The period's total, next to the name in the legend (several series) */
  total?: number
}

interface Props {
  /** One series per card; several are stacked */
  series: SpendingSeries[]
  selectedMonth?: number
  /** One card; omitted on the /cards overview */
  accountId?: string
  title?: string
  subtitle?: string
}

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  if (isEmptyMonthPayload(payload)) return <EmptyMonthTooltip label={label} />
  const rows = payload.filter((p: any) => p.value > 0)
  const total = rows.reduce((s: number, p: any) => s + p.value, 0)
  return (
    <div className="rounded-lg surface-overlay px-3 py-2 text-sm">
      <p className="font-semibold text-foreground mb-0.5">{label}</p>
      {payload.length === 1 ? (
        <p className="text-[hsl(var(--cc))] font-medium tabular-nums"><span data-money>{formatCurrencyWhole(payload[0].value)}</span></p>
      ) : (
        <>
          {rows.map((p: any) => (
            <div key={p.dataKey} className="flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
              <span className="text-muted-foreground">{p.name}:</span>
              <span data-money className="ms-auto ps-3 font-medium text-foreground tabular-nums">{formatCurrencyWhole(p.value)}</span>
            </div>
          ))}
          <div className="mt-1 flex border-t pt-1 font-semibold">
            <span>סה״כ</span>
            <span data-money className="ms-auto ps-3 tabular-nums">{formatCurrencyWhole(total)}</span>
          </div>
        </>
      )}
    </div>
  )
}

function MonthlySpendingChartInner({
  series,
  selectedMonth,
  accountId,
  title = 'חיובים חודשיים',
  subtitle = 'לחיצה על חודש מסננת',
}: Props) {
  // A month click changes the period in place: the page stays, dimmed, until the next one arrives
  const navigate = usePeriodNavigation()
  const params = useSearchParams()
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  const textColor = isDark ? '#8a9ab0' : '#607080'
  const gridColor = isDark ? '#283040' : '#e2e8ed'
  const axes = useChartAxes(textColor)
  // January to December; months without charges are empty slots (ENG-70)
  const rows = yearChartRows(
    series.map(s => s.key),
    (m, key) => series.find(s => s.key === key)?.data[String(m)]
  )

  function handleClick(month: number | undefined) {
    if (!month) return
    navigate(withQueryString(accountPath('CREDIT_CARD', accountId), toggleMonthQuery(params.toString(), month)))
  }

  const chartData = useStableData(rows)
  // Entrance on the shared page beat (ENG-67), in CSS; data changes tween in Recharts
  const { recharts: anim, entering } = useChartEntrance(JSON.stringify(chartData))

  return (
    <section className={`${SECTION} flex flex-col`}>
      <ChartHeader
        title={title}
        subtitle={subtitle}
        legend={series.length > 1 ? series.map(s => ({ label: s.label, color: s.color, total: s.total })) : undefined}
        oneLine
      />
      {/* Fills the card: as tall as a taller neighbour in its row (a long category legend), never shorter than this */}
      <ChartFigure
        label={title}
        summary={describeSeriesSet(series.map(s => ({ name: s.label, points: pointsOf(chartData, s.key) })), formatCurrencyWhole)}
        className={`min-h-48 flex-1 sm:min-h-64${entering ? ' chart-entrance-bars' : ''}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={axes.margin}
            onClick={e => handleClick(clickedMonth(e))}
            style={{ cursor: 'pointer' }}
          >
            <CartesianGrid vertical={false} stroke={gridColor} strokeDasharray="3 4" />
            <XAxis
              dataKey="name"
              {...axes.xAxis}
              {...axes.monthAxis(chartData.length, selectedMonth)}
            />
            <YAxis {...axes.yAxis} />
            <Customized component={<EmptyMonthSlots selectedMonth={selectedMonth} maxWidth={28} />} />
            <Tooltip filterNull={false} content={<CustomTooltip />} cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' }} />
            {series.map((s, i) => (
              <Bar {...anim}
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="cards"
                fill={s.color}
                maxBarSize={28}
                radius={i === series.length - 1 ? [3, 3, 0, 0] : undefined}
              >
                {chartData.map(d => (
                  <Cell
                    key={d.month as number}
                    fillOpacity={!selectedMonth || selectedMonth === d.month ? 1 : 0.3}
                  />
                ))}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ChartFigure>
    </section>
  )
}

export function MonthlySpendingChart(props: Props) {
  return (
    <Suspense fallback={<div className={`${SECTION} h-64 animate-pulse`} />}>
      <MonthlySpendingChartInner {...props} />
    </Suspense>
  )
}
