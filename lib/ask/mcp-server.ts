/**
 * The Ask Tazrim MCP server (ENG-82): the ten read-only tools of lib/ask, described to the model.
 * Built fresh per request (the endpoint is stateless). The tools are called without their `today`
 * option, which is for tests. Errors: bad input (AskInputError) comes back as the tool's own message;
 * anything else as "Internal error", logged by class (and Prisma code) only, never with a message or arguments.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import pkg from '@/package.json'
import { log } from '@/lib/log/logger'
import { AskInputError } from './types'
import { listAccountsTool, listCategoriesTool } from './catalog'
import { comparePeriodsTool, monthlyTotalsTool, spendingByCategoryTool } from './tools-totals'
import { listRecurringTool, listUnusualTool, searchTransactionsTool } from './tools-lists'
import { getProjectionTool, projectWhatIfTool } from './tools-projection'

export const INSTRUCTIONS = [
  "Tazrim is a household's personal finance app. Every tool is read-only and every amount is in ILS.",
  "Before any what-if, call get_projection and read its assumptions.",
  'Never add up transactions yourself: use the totals tools (monthly_totals, spending_by_category, compare_periods).',
  "Repeat each result's notes to the user; they hold caveats such as missing months.",
  'When an income source looks interrupted (it appears in only some of the window months), ask the user instead of guessing.',
  "Affordability questions ('can we afford X', 'what if we spend/earn Y') are answered only with project_what_if: put each planned expense in one_off (direction 'out', on its date) and every income or expense change the user mentions in add_income/add_expense. Answer from scenario.lowPoint, scenario.tight and newlyTight next to baseline.",
  'Never add, subtract or take a percentage of any balance or amount from get_projection yourself. A one-off changes every later month, which only project_what_if computes.',
  "compare_periods: a is the earlier (baseline) period, b is the period being explained; delta = b − a. For 'why were the cards lower this month than last month', a = last month, b = this month.",
].join('\n')

const month = z.string().describe('Month as YYYY-MM')
const date = z.string().describe('Date as YYYY-MM-DD')
const scope = z.enum(['all', 'bank', 'cards']).describe("'bank', 'cards' (card charges by billing month) or 'all' (household cash flow)")
const kind = z.enum(['expense', 'income']).optional()
const baselineMonth = z.string().describe('Baseline (earlier) period, YYYY-MM')
const explainedMonth = z.string().describe('Period being explained (later), YYYY-MM')

const SCOPES_TEXT =
  "Scope 'bank' is the bank accounts, 'cards' is card charges counted in their billing month, and 'all' is household cash flow: the bank's card payments are replaced by the card charges, so nothing is counted twice."
const NOTES_TEXT = 'Repeat the notes in the result to the user.'

const add = z.object({
  name: z.string().describe('Short name of the item'),
  monthly: z.number().describe('Monthly amount in ILS, positive'),
  from: date,
  to: date.optional().describe('Last day it applies; omit for open-ended'),
  replaces: z.string().optional().describe('A source key from get_projection whose history-based amount this item replaces from its start date'),
})

type Result = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean }

async function run(tool: string, fn: () => Promise<object>): Promise<Result> {
  try {
    const result = await fn()
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result as Record<string, unknown> }
  } catch (e) {
    if (e instanceof AskInputError) return { isError: true, content: [{ type: 'text', text: e.message }] }
    // The message can hold the query and its arguments (Prisma does): only the class and a Prisma code are logged
    const name = e instanceof Error ? e.name.slice(0, 60) : typeof e
    const code = typeof (e as { code?: unknown } | null)?.code === 'string' && /^P\d{4}$/.test((e as { code: string }).code) ? ` ${(e as { code: string }).code}` : ''
    log.warn('mcp', `${tool} failed: ${name}${code}`, { tool })
    return { isError: true, content: [{ type: 'text', text: 'Internal error' }] }
  }
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export function createAskServer(): McpServer {
  const server = new McpServer({ name: 'tazrim', version: pkg.version }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'list_accounts',
    {
      title: 'List accounts',
      description: `Lists the bank and card accounts with their display names and the date range of their data. Use it to see what data exists. For card accounts dataFrom and dataTo are purchase dates. Amounts elsewhere are ILS. ${NOTES_TEXT}`,
      annotations: READ_ONLY,
    },
    () => run('list_accounts', () => listAccountsTool())
  )

  server.registerTool(
    'list_categories',
    {
      title: 'List categories',
      description: `Lists the category names with their kind (expense or income), as stored, mostly in Hebrew. Use the names exactly when filtering by category. ${NOTES_TEXT}`,
      annotations: READ_ONLY,
    },
    () => run('list_categories', () => listCategoriesTool())
  )

  server.registerTool(
    'monthly_totals',
    {
      title: 'Monthly totals',
      description: `Income, expenses and net per month for a range of at most 36 months. Amounts are in ILS. ${SCOPES_TEXT} ${NOTES_TEXT}`,
      inputSchema: { from: month, to: month, scope },
      annotations: READ_ONLY,
    },
    a => run('monthly_totals', () => monthlyTotalsTool(a))
  )

  server.registerTool(
    'spending_by_category',
    {
      title: 'Spending by category',
      description: `Totals per category for a period in ILS, optionally compared with a second period (compare_from and compare_to) with deltas. Each category also has monthlyAverage, its average per month over the year of 'to' (only finished months with data; averagePeriod says how many), and totalMonthlyAverage is the same for all the categories of that year together. The averages are ready: copy them, never divide yourself; null means that the year has no finished month yet. kind is 'expense' (default) or 'income'. ${SCOPES_TEXT} ${NOTES_TEXT}`,
      inputSchema: { from: month, to: month, scope, compare_from: month.optional(), compare_to: month.optional(), kind },
      annotations: READ_ONLY,
    },
    a => run('spending_by_category', () => spendingByCategoryTool(a))
  )

  server.registerTool(
    'compare_periods',
    {
      title: 'Compare two periods',
      description: `Compares period A (the earlier, baseline period) with period B (the period being explained) in ILS: both totals and delta = B − A, explained by category. The category deltas add up exactly to the delta. kind is 'expense' (default) or 'income'. ${SCOPES_TEXT} ${NOTES_TEXT}`,
      inputSchema: { a_from: baselineMonth, a_to: baselineMonth, b_from: explainedMonth, b_to: explainedMonth, scope, kind },
      annotations: READ_ONLY,
    },
    a => run('compare_periods', () => comparePeriodsTool(a))
  )

  server.registerTool(
    'search_transactions',
    {
      title: 'Search transactions',
      description: `Finds transactions by description text, dates, accounts, categories and amount range, newest first, at most 100 rows. Amounts are in ILS. Card rows are dated by purchase date; totals tools count card charges in their billing month. Account and category names are as list_accounts and list_categories return them. ${NOTES_TEXT}`,
      inputSchema: {
        text: z.string().optional().describe('Part of the description or merchant name'),
        from: date.optional(),
        to: date.optional(),
        accounts: z.array(z.string()).optional().describe('Account display names'),
        categories: z.array(z.string()).optional().describe('Category names'),
        min_amount: z.number().optional().describe('ILS, absolute value'),
        max_amount: z.number().optional().describe('ILS, absolute value'),
        limit: z.number().int().optional().describe('Rows to return, default 50, at most 100'),
      },
      annotations: READ_ONLY,
    },
    a => run('search_transactions', () => searchTransactionsTool(a))
  )

  server.registerTool(
    'list_recurring',
    {
      title: 'Recurring charges',
      description: `Lists recurring series, detected and manual, with cadence, latest amount in ILS, previous amount, the change and when it happened, and the next expected date. Use it to see whether a recurring charge went up. Dismissed series are left out. ${NOTES_TEXT}`,
      inputSchema: { include_inactive: z.boolean().optional().describe('Also list series that seem to have stopped') },
      annotations: READ_ONLY,
    },
    a => run('list_recurring', () => listRecurringTool(a))
  )

  server.registerTool(
    'list_unusual',
    {
      title: 'Unusual transactions',
      description: `Lists unusual transactions that the user has not dismissed, each with the reason it stands out. Recurring charges are exempt, as in the app. Amounts are in ILS. ${NOTES_TEXT}`,
      inputSchema: { from: date.optional(), to: date.optional() },
      annotations: READ_ONLY,
    },
    a => run('list_unusual', () => listUnusualTool(a))
  )

  server.registerTool(
    'get_projection',
    {
      title: 'Balance projection',
      description: `Projects the bank balance month by month in ILS, with the low point and its date, tight months, and the assumptions: the history window, recurring items, everyday medians per category, and income and expense sources with stable keys and how many window months each appeared in. Call it before project_what_if and read the assumptions. This is the baseline only. It does not answer 'can we afford X': for any planned expense or income change, call project_what_if with it next. Do not adjust these balances yourself. ${NOTES_TEXT}`,
      annotations: READ_ONLY,
    },
    () => run('get_projection', () => getProjectionTool())
  )

  server.registerTool(
    'project_what_if',
    {
      title: 'What-if projection',
      description:
        `Use this for every affordability or 'what if' question. Example: {one_off:[{name:'Trip',amount:20000,date:'2027-08-01',direction:'out'}], add_income:[{name:'Salary back',monthly:9000,from:'2027-01-01',replaces:'income:<key from get_projection>'}], target_month:'2027-08'}. Answer from scenario.lowPoint, scenario.atTarget, scenario.tight and newlyTight compared with baseline. ` +
        `Recomputes the projection with adjustments and returns it next to the baseline; nothing is saved. Amounts are in ILS. Call get_projection first and read its assumptions. ` +
        `If an income stopped and restarted, use 'replaces' with that source's key from get_projection on an add_income item; a replaced source's history amount returns after the item's 'to'. ` +
        `If it is unclear what the user means, ask the user instead of guessing. ${NOTES_TEXT}`,
      inputSchema: {
        history_from: date.optional().describe('Average everyday flows from this date on (not with history_months)'),
        history_months: z.number().int().optional().describe('Average everyday flows over this many months (not with history_from)'),
        add_income: z.array(add).optional(),
        add_expense: z.array(add).optional(),
        one_off: z
          .array(z.object({ name: z.string(), amount: z.number().describe('ILS, positive'), date, direction: z.enum(['in', 'out']) }))
          .optional(),
        drop_series: z.array(z.string()).optional().describe('Source keys from get_projection to leave out, for example an instalment that has finished'),
        target_month: month.optional().describe('Month to report the balance for'),
      },
      annotations: READ_ONLY,
    },
    a => run('project_what_if', () => projectWhatIfTool(a))
  )

  return server
}
