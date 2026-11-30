import { cookies } from 'next/headers'
import { ScrollHintList } from '@/components/ui/scroll-hint-list'
import { Building2, FileSpreadsheet, Upload } from 'lucide-react'
import { columnsCookie, parseColumns } from '@/lib/tables/columns'
import { cn } from '@/lib/utils/cn'
import { bankStats } from '@/components/bank/bank-summary-cards'
import { StatPanel } from '@/components/dashboard/summary-cards'
import { IncomeExpenseChart } from '@/components/bank/income-expense-chart'
import { BankSummaryRow } from '@/components/accounts/account-cards'
import { EmptyState, ManageAccountsLink, PageHeading } from '@/components/accounts/page-parts'
import { listAccounts } from '@/lib/db/accounts'
import { getBankBalanceAt, getBankBalanceBefore, getBankBalancePoints, getBankMonthlySummary, getBankTransactions } from '@/lib/db/bank'
import { BalanceChart } from '@/components/bank/balance-chart'
import { BankTransactionsTable } from '@/components/bank/transactions-table'
import { DataSwap } from '@/components/ui/data-swap'
import { FlowFilter } from '@/components/bank/flow-filter'
import type { TableAccount } from '@/components/accounts/account-tag'
import { getBankCategoryMonthly } from '@/lib/db/bank-categories'
import { withCategorySuggestions } from '@/lib/db/category-suggestions'
import { getCategories } from '@/lib/db/categories'
import { listGenericDescriptions } from '@/lib/db/generic-descriptions'
import { getUnusualFlagMap } from '@/lib/db/unusual'
import { getRecurringSeries } from '@/lib/db/recurring'
import { asJson } from '@/lib/db/summary'
import { parseBankFlow } from '@/lib/insights/bank-categories'
import { rankCategories } from '@/lib/insights/category-insights'
import { recurringNameMap } from '@/lib/insights/recurring-overrides'
import { categoryColorMap } from '@/lib/utils/category-colors'
import { combinedBalance } from '@/lib/insights/combined-balance'
import { BANK_COLORS } from '@/lib/nav/state'
import { seriesColor } from '@/lib/accounts/colors'
import { accountHref, accountPath } from '@/lib/accounts/routes'
import { bankCategoryAnalysisHref } from '@/lib/accounts/category-links'
import { CardStackTotal } from '@/components/cards/card-wallet'
import { WalletViews } from '@/components/cards/wallet-views'
import {
  bankPeriodTotals,
  lastMonthWithData,
  monthHasData,
  sumBankMonthly,
} from '@/lib/insights/account-overview'
import { monthProgress } from '@/lib/insights/month-progress'
import { monthName } from '@/lib/utils/date'
import { badgeCards } from '@/lib/accounts/payment-badge'
import { withResolvedPeriod } from '@/lib/period-server'

interface SearchParams {
  year?: string
  month?: string
  // The table's filters, as on an account's page (they narrow the table only)
  search?: string
  merchant?: string
  category?: string
  /** in = income only, out = expenses only */
  flow?: string
  showIgnored?: string
}

/**
 * Every listed account's rows for the table: the same query, flags and categories
 * as an account's page (app/banks/[accountId]/page.tsx), over all of them
 */
async function getTableData(ids: string[], params: SearchParams & { year: string }) {
  const year = Number(params.year)
  const month = params.month ? Number(params.month) : undefined
  const [txs, insights, categories, genericDescriptions] = await Promise.all([
    // Same query as /api/bank/transactions?accountId=… (first page of 50 unless a month is selected)
    getBankTransactions({
      accountId: ids,
      year,
      month,
      search: params.search,
      merchant: params.merchant,
      category: params.category,
      direction: parseBankFlow(params.flow),
      showIgnored: params.showIgnored === 'true',
      take: month ? undefined : 50,
    }).then(withCategorySuggestions),
    // Flags for the whole year, so rows loaded with "load more" get badges too
    getRecurringSeries().then(async r => ({
      flags: await getUnusualFlagMap({ since: `${year}-01-01`, until: `${year}-12-31`, recurring: { ids: r.transactionIds } }),
      recurring: recurringNameMap(r.series, ids),
    })),
    // The pills' colours, ranked by the year across the accounts (as the analysis page does)
    Promise.all([
      getBankCategoryMonthly(ids, year, 'OUT'),
      getBankCategoryMonthly(ids, year, 'IN'),
      getCategories('EXPENSE'),
      getCategories('INCOME'),
    ]),
    listGenericDescriptions(),
  ])
  const [expenseMonthly, incomeMonthly, expenseCategories, incomeCategories] = categories
  return {
    transactions: asJson(txs),
    unusual: insights.flags.bank,
    recurring: insights.recurring,
    categoryColors: { ...categoryColorMap(rankCategories(incomeMonthly)), ...categoryColorMap(rankCategories(expenseMonthly)) },
    expenseCategories: asJson(expenseCategories),
    incomeCategories: asJson(incomeCategories),
    genericDescriptions,
  }
}

/** Every (non-archived) bank account: the wallet's stack (layout), the combined summary beside it. */
export default async function BanksPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await withResolvedPeriod(await searchParams)
  const year = params.year
  const month = params.month ? Number(params.month) : undefined
  const period = { year, ...(month ? { month: String(month) } : {}) }

  // The cards a card-payment row links to (archived too: an old row keeps its card)
  const cardAccountsPromise = listAccounts({ kind: 'CREDIT_CARD', includeArchived: true })
  const accounts = await listAccounts({ kind: 'BANK' })
  // The per-account figures and the table below (every account's rows) read independently, so they run together
  const [perAccount, table, cardAccounts] = await Promise.all([
    Promise.all(
      accounts.map(async (account, i) => {
        const [monthly, [latest], balancePoints, balanceBefore, balanceAt] = await Promise.all([
          getBankMonthlySummary(Number(year), account.id),
          // newest row in the period: its balance is the account's balance then
          getBankTransactions({ accountId: account.id, year: Number(year), month, take: 1 }),
          getBankBalancePoints(account.id, Number(year), month),
          getBankBalanceBefore(account.id, Number(year), month),
          getBankBalanceAt(account.id, Number(year), month),
        ])
        const color = seriesColor(account.color, BANK_COLORS[i % BANK_COLORS.length])
        return { account, monthly, latest, balancePoints, balanceBefore, balanceAt, color, totals: bankPeriodTotals(monthly, month, { year: Number(year) }) }
      })
    ),
    // Skipped with no accounts (the empty state below)
    accounts.length ? getTableData(accounts.map(a => a.id), params) : null,
    cardAccountsPromise,
  ])

  // Bank accounts only: card charges are already inside these expenses
  const combined = sumBankMonthly(perAccount.map(a => a.monthly))
  // The averages count finished months only: the month in progress would drag them down (ENG-107)
  const totals = bankPeriodTotals(combined, month, { year: Number(year) })
  const inProgress = !!month && monthProgress(Number(year), month).inProgress
  const chartData = Object.entries(combined).map(([m, d]) => ({ month: Number(m), ...d }))
  const hasData = lastMonthWithData(combined) > 0
  const several = accounts.length > 1

  // On the navy pocket: the balance across the accounts (each one's latest balance by the period's end, idle accounts included)
  const stackBalance = perAccount.reduce((sum, a) => sum + (a.balanceAt ?? 0), 0)

  const heading = (
    <PageHeading period={{ year: Number(year), month }} title="בנקים">
      <ManageAccountsLink />
    </PageHeading>
  )

  if (accounts.length === 0 || !table) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        {heading}
        {/* The heading is a div (PageHeading), so the entrance goes on the empty state's own wrapper */}
        <div className="page-in">
          <EmptyState
            icon={Building2}
            title="אין חשבונות בנק"
            text="הוסף חשבון בנק או העלה קובץ תנועות כדי לראות כאן את ההכנסות וההוצאות."
            actions={[
              { href: '/upload', label: 'העלאת קבצים', icon: Upload, primary: true },
              { href: '/settings/data#accounts', label: 'ניהול חשבונות' },
            ]}
          />
        </div>
      </div>
    )
  }

  const tableAccounts: TableAccount[] = perAccount.map(({ account, color }) => ({
    id: account.id,
    name: account.displayName,
    color,
    provider: account.provider,
  }))
  const flow = parseBankFlow(params.flow)
  const fetchSp = new URLSearchParams({ year })
  if (params.search) fetchSp.set('search', params.search)
  if (params.merchant) fetchSp.set('merchant', params.merchant)
  if (params.category) fetchSp.set('category', params.category)
  if (params.flow) fetchSp.set('flow', params.flow)
  if (params.showIgnored) fetchSp.set('showIgnored', params.showIgnored)
  const hasMore = !month && table.transactions.length >= 50

  // The accounts themselves are the wallet in app/banks/layout.tsx; this page
  // fills the grid around it, as /cards does (components/cards/card-wallet.tsx, .wallet-shell)
  return (
    <div className="contents">
      <div className="wallet-shell__head">{heading}</div>
      {/* The balance on the navy pocket, and at its foot the period's net */}
      <CardStackTotal value={stackBalance} net={{ value: totals.net, label: month ? `נטו ב${monthName(month)}` : `נטו ב־${year}` }} />

      {/* Beside the wallet, as tall as it: each account's figures (as the card list on /cards),
          then the four period figures in a compact card filling the rest */}
      {/* Phones: the transactions, or (מגמות) these figures and the charts */}
      <WalletViews enabled={hasData}>
      <div className={cn('wallet-shell__beside flex flex-col gap-3', hasData && 'wallet-shell__beside--fit')}>
        {/* Beside a wallet of fixed height: past a few accounts the list scrolls in its own card,
          and the figures under it keep their size (they never shrink under the list) */}
      <ScrollHintList className="min-h-0 shrink divide-y overflow-y-auto overscroll-contain rounded-xl surface">
          {perAccount.map(({ account, latest, color, totals: t }) => (
            <BankSummaryRow
              key={account.id}
              href={accountHref('BANK', account.id, period)}
              name={account.displayName}
              provider={account.provider}
              color={color}
              colorChoice={account.color}
              expense={t.expense}
              balance={latest?.balance}
            />
          ))}
        </ScrollHintList>
        {hasData ? (
          <StatPanel
            compact
            className="shrink-0 grow"
            stats={bankStats({
              income: totals.income,
              expense: totals.expense,
              averageExpense: totals.averageExpense,
              averageIncome: totals.averageIncome,
              monthLabel: month ? monthName(month) : undefined,
              monthHasData: !!month && monthHasData(combined, month),
              monthInProgress: inProgress,
            })}
          />
        ) : (
          <EmptyState
            icon={FileSpreadsheet}
            title={`אין תנועות בנק לשנת ${year}`}
            text="העלה קובץ תנועות מהבנק כדי לראות כאן את התזרים החודשי."
            actions={[{ href: '/upload', label: 'העלאת קבצים', icon: Upload, primary: true }]}
          />
        )}
      </div>

      <div className="wallet-shell__rest space-y-6">
        {/* The same pair as on an account's page: income vs. expenses, and the balance
            (every account's together) with the category analysis link */}
        {hasData && (
          <div data-view="trends" className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
            <IncomeExpenseChart
              data={chartData}
              selectedMonth={month}
              flow={flow}
              subtitle={several ? 'כל חשבונות הבנק יחד · לחיצה על חודש מסננת' : undefined}
            />
            <BalanceChart
              data={combinedBalance(perAccount.map(a => a.balancePoints), perAccount.map(a => a.balanceBefore))}
              subtitle={several ? 'כל החשבונות יחד · כל התנועות בתקופה' : undefined}
              analysisHref={bankCategoryAnalysisHref(undefined, period)}
            />
          </div>
        )}

        {/* Every account's rows together, as on an account's page; card payments stay,
            as bank money going out */}
        {(hasData || table.transactions.length > 0 || params.showIgnored === 'true' || params.merchant || params.search || params.category) && (
          // Stays mounted while the keyed table remounts, so the new rows ease in
          <div data-view="list">
          <DataSwap swapKey={[params.merchant, params.search, params.month, params.year, params.category, params.flow, params.showIgnored].join('|')} height>
            <BankTransactionsTable
              key={[params.merchant, params.search, params.month, params.year, params.category, params.flow, params.showIgnored].join('|')}
              accounts={tableAccounts}
              transactions={table.transactions}
              showIgnored={params.showIgnored === 'true'}
              hasMore={hasMore}
              fetchParams={hasMore ? fetchSp.toString() : undefined}
              unusual={table.unusual}
              recurring={table.recurring}
              initialColumns={parseColumns((await cookies()).get(columnsCookie('bank'))?.value, 'bank')}
              expenseCategories={table.expenseCategories}
              incomeCategories={table.incomeCategories}
              categoryColors={table.categoryColors}
              genericDescriptions={table.genericDescriptions}
              cards={badgeCards(cardAccounts)}
              transferTargets={accounts.map(a => ({ id: a.id, name: a.displayName }))}
              activeCategory={params.category}
              flowFilter={<FlowFilter key="flow" basePath={accountPath('BANK')} params={params} current={flow} />}
            />
          </DataSwap>
          </div>
        )}
      </div>
      </WalletViews>
    </div>
  )
}
