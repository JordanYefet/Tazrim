# Ask Tazrim: read-only MCP server — design (ENG-82 v1)

Date: 2026-12-02. Status: agreed with the owner in conversation and reviewed by a builder check. This is the build brief. The same text is the Linear document attached to ENG-82.

## Intent

The owner wants to ask questions about the household's money in plain language and get correct, explained answers. For example:

* "My credit cards came to ₪8,000 less this month than last month. What changed?"
* "Can we afford a week in Paris in August, 2 adults and 2 children?" (my wife went back to work after 10 months of maternity leave, so the 2-year average undercounts her salary)
* "Did any instalment or subscription go up without me noticing?"

Answers come from Tazrim's own data (synced, categorised transactions), never from the banks directly. Tazrim stores no AI key. The user's own AI client does the thinking, and Tazrim does the arithmetic.

Why MCP and not a built-in chat:

* The owner's Claude subscription works as it is.
* Tazrim stores no AI key.
* A real Claude client answers better than a chat we would build.

A built-in chat comes in v2 (below) and reuses the same tool layer.

Security is a selling point of Tazrim: the vault, network isolation, passkeys and the "this computer" door. This feature must keep that bar, and say plainly what it sends.

## How the owner will use it (v1)

1. The owner turns the feature on in Settings → Advanced.
2. On the home Mac, a **dedicated Claude Code session** runs in its own empty folder (for example `~/tazrim-ask`).
   * Its settings allow **only** the Tazrim MCP tools: no shell, no file reads or writes, no web.
   * It is configured by files Tazrim provides (see "The locked session").
3. Away from home, the owner opens that session from the Claude app on the phone and asks. This works the same way the owner talks to coding sessions today (Claude Code remote control).
4. Nothing in the home network is reachable from the internet. The Mac keeps an outgoing connection to Anthropic, and the MCP server is only reachable from the Mac itself.

Anyone else running Tazrim connects the same server from Claude Desktop, Claude Code, or a local-model app that supports MCP (LM Studio, or Ollama through an MCP-capable client). Nothing is Claude-specific.

## What leaves the machine

This must be said plainly in the UI and docs.

* When the user asks, the tool results are sent to the AI provider they connected. The Tazrim database never leaves the machine.
* Tools return small computed results (totals, deltas, short row lists), not whole tables.
* Never returned:
  * bank or card passwords, or anything from the vault;
  * account numbers or card numbers;
  * notes or uploaded file names;
  * sessions or tokens.
* Merchant names and transaction descriptions are returned when the question needs them. They are what makes an answer useful.
* The only fully local option is a local model. The docs say so, and that small models answer worse.
* The docs point Claude account owners to their model-training setting, without making claims about Anthropic's defaults.

## Goals

* A read-only MCP server inside the Tazrim app, off by default.
* Tools that do the math and explain it, so the model only narrates.
* A projection the model can inspect (its assumptions) and recompute with what-ifs, without saving anything.
* A connection approved with the person's existing Tazrim sign-in (passkey or password). No new password, PIN or API key for the user to manage. (Owner rule: every feature reuses the sign-in credentials.)
* Reachable only from the computer Tazrim runs on.
* The locked "ask" session template and clear docs.

## Non-goals (v1)

* Any write: recategorise, confirm series, save a projection correction. (These are recorded under "Later" in ENG-82.)
* Public or remote access. claude.ai and ChatGPT web connectors need a public URL.
* An in-app chat, and other household members asking. Both are v2.
* Bundling or recommending a specific local model.

## Anti-goals (a failure even if it "works")

* The model adds up raw rows and states a wrong total.
* Card spending counted twice, or card months taken by purchase date instead of billing date.
  * The bank row of the card payment already contains the card charges (ENG-3).
  * Card charges belong to their billing month (ENG-46).
* Ignored rows, or transfers between own accounts, counted. Transfers are shown but counted nowhere (ENG-30).
* The endpoint reachable from the phone port, the LAN or the internet.
* A token that works forever, can't be seen, or can't be revoked.
* Anything from the vault, or any credential, reachable through a tool.

## Architecture

### Tool layer

Pure functions with typed input and output (zod schemas), each wrapping existing logic:

* **Projection:** `lib/insights/projection.ts` (pure `projectBalance` and `everydayFlows`, with `WINDOW_MONTHS = 24`) and the DB layer `getProjection` in `lib/db/projection.ts`.
* **Recurring:**
  * `lib/insights/recurring.ts`: `detectRecurring` and `PriceIncrease`.
  * `lib/insights/manual-recurring.ts`.
  * `getRecurringSeries` in `lib/db/recurring.ts`, which honours dismissed and confirmed overrides.
* **Unusual:** `getUnusualTransactions` in `lib/db/unusual.ts`, which excludes dismissed rows.
* **Search:** `searchTransactions` in `lib/db/search.ts`.
* **Totals:**
  * `lib/db/summary.ts`;
  * `lib/insights/category-insights.ts`;
  * `countsInTotals` in `lib/insights/transfer.ts`;
  * card billing months.

v2's in-app chat will call this same layer directly. MCP is one adapter over it.

### Tools (v1)

All amounts are in ILS, rounded to the agora, and dates are ISO. Every list is capped and says when it was cut. Every result carries a short `notes` array of caveats the model should repeat, such as missing statements, a month still in progress, or too little history.

| Tool | Answers | Returns |
| -- | -- | -- |
| `list_accounts` | what data exists | accounts: display name, bank or card, data from and to, last sync. No numbers. |
| `list_categories` | category names | names and kind |
| `monthly_totals` | "how did we do each month" | income, expenses and net per month, for a range and a scope (see decision 3) |
| `spending_by_category` | "where did it go" | totals per category for a period, optionally compared with another period, with deltas |
| `compare_periods` | the ₪8,000 question | for two periods and a scope: total A, total B and the delta, then the delta explained (see decision 4). **The parts add up to the delta.** |
| `search_transactions` | "show me the charges at X" | filtered rows (date, account display name, description, amount, category), at most 100 |
| `list_recurring` | "did anything go up" | each series with cadence, latest amount, previous amount, the change and when, and next expected date. Detected and manual; dismissed left out. |
| `list_unusual` | "anything odd" | unusual rows not dismissed, with the reason |
| `get_projection` | "where are we heading" | expected balance month by month, the low point and its date, tight months, **and the assumptions**: window used, months of history, recurring items, everyday medians per category, and income and expense sources with stable keys and how many window months each appeared in |
| `project_what_if` | the Paris question | the projection recomputed with adjustments, next to the baseline: low point, balance at a target month, months that turn tight. Nothing is saved. |

`project_what_if` takes these adjustments. All are optional and can be combined:

* `history_from` (a date) or `history_months` (n): average everyday flows over a shorter window, for when life changed.
* `add_income` and `add_expense`: name, monthly amount, from date and optional end date, with an optional `replaces` (a source key). With `replaces`, that source's history-based amount is dropped from the from date and the new amount is used instead. This is the "her salary is back" case, with no double count against the diluted average.
* `one_off`: name, amount, date, in or out. For example "Paris, ₪Y on 1 August". This is ENG-111's calculation; nothing is stored.
* `drop_series`: source keys to leave out, income or expense (for example an instalment the user says has finished).

The tool descriptions tell the model to look at `get_projection`'s assumptions first, and to ask the user when an income source looks interrupted rather than guess.

Tool descriptions are in English. Data stays as stored, so category and merchant names are mostly Hebrew.

### MCP adapter

* The endpoint is `POST /api/mcp`, using MCP Streamable HTTP. It is stateless and uses the official TypeScript MCP SDK, pinned to an exact version at least two weeks old.
* It exposes only the tools above. v1 needs no resources or prompts; one short "how to use these tools" prompt is optional.
* Each call goes into the existing debug log, API style (method, tool name, status, ms). The result body is never logged.
* Calls are rate limited per token.
* It answers 404 when the feature is off, and is always off in the read-only demo.

### Who can reach it

* Only through the "this computer" door: `isThisComputer()` in `lib/local-request.ts`. Docker publishes the door on 127.0.0.1 only.
* Requests on the phone port, the LAN, the Caddy HTTPS name or a tunnel are refused, even with a valid token.
* Outside Docker (the dev server), the existing local-request checks in the same file decide.
* Network isolation needs no change, since nothing new goes out.

### Sign-in for the connection

OAuth 2.1, as the MCP spec describes, served by Tazrim itself. Clients that support it (Claude Code, Claude Desktop) open the browser once:

1. The client discovers Tazrim's authorization metadata and registers itself (dynamic client registration).
2. The browser opens Tazrim's approve page at the person's usual sign-in address (decision 1). The person signs in as usual if needed, sees which app is asking and what it can read, and approves with their passkey or password. This is `confirmSignedInPerson` in `lib/auth/confirm.ts`, the same step as deleting all data or downloading a backup.
3. Tazrim issues a short-lived access token and a refresh token, stored hashed and tied to that person.

Rules:

* In v1 only admins can approve a connection. Members come with v2.
* Connected apps are listed in Settings → Advanced with their name, created date and last use, and a remove button. Removing an app, removing the person or turning the feature off revokes access at once.
* Refresh tokens expire after a period without use. The builder picks it; 30 days is suggested.
* `/api/mcp` and the OAuth endpoints are excluded from the session-cookie redirect in `middleware.ts` (`isPublicPath` in `lib/auth/config.ts`) and do their own checks (decision 2).
* With sign-in turned off (`TAZRIM_AUTH=off`, development on demo data only), the endpoint accepts calls from this computer without a token, so the demo dev server can be tested.
* Clients that can't do OAuth (some local-model apps) use the `mcp-remote` bridge, which runs the same browser approval. The docs cover it. There is no static API key in v1.

### Settings

A new section in Settings → Advanced. It is in Hebrew like the rest of Advanced (only the topology map is in English), admin only, and hidden in read-only mode. It has:

* a switch, off by default. `TAZRIM_MCP=1` in `.env` turns it on and shows it locked, like other settings;
* the plain-language "what leaves the machine" text above;
* the connection address for this computer, with a copy button;
* the list of connected apps, each with a remove button;
* a link to the docs page with the locked-session setup.

### The locked session

Tazrim ships a ready folder template for the dedicated Claude Code session, in the docs plus an `examples/` folder. The builder decides where. It contains:

* `.mcp.json`: the Tazrim server at the computer door address.
* `.claude/settings.json`: permissions that allow only `mcp__tazrim__*` and deny the built-in tools (Bash, Read, Write, Edit, WebFetch, WebSearch and so on). The builder checks the exact keys against current Claude Code docs.
* `CLAUDE.md`, telling the session to:
  * answer only from Tazrim tools, and never do arithmetic the tools can do;
  * say which period and scope an answer covers;
  * ask before projecting when history doesn't match the present, such as an income that stopped and restarted;
  * answer in the user's language.

The docs page is `docs/ai-agents.md`, linked from `docs/settings.md` and the README. It covers turning the feature on, the locked session, Claude Desktop, local models, what leaves the machine, and the v1 limits (read-only, no remote connectors).

## Decisions settled at review

These are Claude's calls; the owner can overrule any of them.

1. **Where approval happens.** Passkeys are bound to a host name, so a passkey made on the HTTPS name does not work on `localhost`.
   * The approve page runs at the person's usual sign-in address: the HTTPS name when HTTPS is on (Caddy → app), otherwise the computer door (`http://localhost:3000`).
   * The metadata's `authorization_endpoint` points there. It may be on a different host from the token endpoint.
   * Approval takes a passkey or password, whichever works at that address.
   * With no session cookie, the page shows the normal sign-in first. The token is tied to whoever signed in, and only admins can approve.
2. **Endpoint rules.**
   * Door only (`isThisComputer`, or the local checks outside Docker): protected-resource metadata, authorization-server metadata, client registration, the token endpoint and `/api/mcp`.
   * The issuer is the door address, `http://localhost:${TAZRIM_PORT:-3000}`. Compose publishes it on 127.0.0.1 only.
   * The authorize page is at the sign-in address from decision 1 and requires a normal session.
   * Redirect URIs must be loopback only (`http://127.0.0.1:*` or `http://localhost:*`). They are checked at registration and again at authorize.
   * All of these are excluded from the cookie redirect in `middleware.ts` and do their own checks.
3. **Scopes and the card rule.**
   * `cards`: card charges grouped by billing month (ENG-46), the same numbers the cards pages show.
   * `bank`: bank rows.
   * `all`: household cash flow. Each card-payment row on the bank is replaced by the card charges it pays, by billing month. Nothing is counted twice, and spending shows by category. The projection already does this substitution (ENG-3).
   * Ignored rows and transfers between own accounts (`countsInTotals`) are left out everywhere.
   * A month's total must match what the app's pages show for that month and scope. Tests assert that the tools match those functions.
4. **How `compare_periods` explains a delta.**
   * Only one breakdown has to add up to the delta: per-category deltas, with uncategorised as a category of its own.
   * Inside each category, it lists the top merchants driving the change, plus an "other" remainder, so each category adds up too. Merchants are grouped by normalised description, using `normalizeMerchant`.
   * Instalments started or ended, new or gone merchants, and the largest one-offs are annotations that point into those categories, not a second total.
5. **What-if replaces a source rather than adding to it:** the `replaces` field above. `drop_series` accepts income and expense sources. `one_off` lives only in memory.
6. **Storage.**
   * New Prisma tables for registered clients, authorization codes, and hashed access and refresh tokens, each with the person, client name, created date and last use. `randomToken`, `hashToken` and `sameHash` come from `lib/auth/tokens.ts`.
   * They ship as a normal migration in `prisma/migrations`. The app already backs up before migrations (ENG-95).
   * Revoking deletes the rows. Turning the feature off deletes all of them, so turning it back on means connecting again.
7. **Rate limiting.** The existing in-memory limiter (`allow` in `lib/auth/http.ts`) is enough. It resets on restart, which is fine.
8. **The `.env` lock.** `TAZRIM_MCP=1` behaves like the other `.env`-locked settings in `lib/settings/app-settings.ts`: shown as on and locked, so the switch can't turn it off.

## Done when

- [ ] Off by default, on through the setting or `TAZRIM_MCP=1`, and 404 when off.
- [ ] Refused without a valid token, and refused on the phone port even with one. Removing a connected app stops it at once.
- [ ] Connecting from Claude Code opens the browser, approval takes the person's passkey or password, and the app then appears in Settings.
- [ ] On demo data, the locked session answers "why were the cards lower this month than last month" with parts that add up to the real delta.
- [ ] On demo data, a what-if with an income added from a date (replacing a source) plus a one-off expense changes the low point as expected, and nothing is written to the database.
- [ ] `list_recurring` shows price changes.
- [ ] Tool-layer tests use fake data only, with no real data in fixtures or docs.
- [ ] The docs page exists as described above.

## Left to the builder

* File and folder names, and the exact zod shapes.
* Caps, limits and token lifetimes.
* Whether the OAuth pieces use a library or a small hand-written server. Either way, the MCP SDK's client must be able to connect to it.
* Debug-log format details, and the Settings layout within existing components.

## Later (recorded in ENG-82)

* **v2:** an in-app chat with an API key that calls this tool layer directly, so each household member asks with their own sign-in. Where the key lives (`.env` or the vault) is decided then.
* **Writes**, each approved by the user. The first is saving a projection correction ("her salary is back").
* **Remote access** for web connectors.
