# AI assistant

[Back to README](../README.md)

## What it is

Tazrim can answer questions about your money through an AI assistant, for example Claude or a model that runs on your computer. The assistant calls a small set of read-only tools inside Tazrim. The tools do the math (totals, differences, the projection). The assistant only explains.

It is off by default. It reads your data and never changes it.

## What leaves the machine

- The Tazrim database never leaves your computer.
- When you ask a question, the results of the tools the assistant called are sent to the AI provider you connected. They are small: totals, differences and short lists of rows, not whole tables.
- Merchant names and transaction descriptions are included when the question needs them.
- Never returned: bank or card passwords or anything from the vault, account or card numbers, notes and uploaded file names, sessions and tokens.
- The only fully local option is a local model (see [Local models](#local-models)). Smaller models answer worse.
- If you use a Claude account, check its privacy settings for whether your chats may be used to improve models.

## Turning it on

1. Open **Settings → Advanced** and find **עוזר AI**.
2. Turn the switch on. Only admins can.

To lock it on, put `TAZRIM_MCP=1` in `.env`. The switch then shows as locked, like other settings that `.env` decides.

The same section lists the connected apps, with a remove button for each. Turning the switch off revokes all of them at once.

## Connection address

`http://localhost:3000/api/mcp`. If you changed `TAZRIM_PORT`, use that port instead of 3000.

It works only from the computer Tazrim runs on. It is refused from the phone address, from the home network and from the HTTPS name, even with a valid sign-in.

## The locked session

This is a dedicated Claude Code session that can only call the Tazrim tools. You can open it from your phone.

1. Copy the folder `examples/ask-session` to a new, empty folder, for example `~/tazrim-ask`. Keep that folder empty apart from the template.
2. Run `claude` in it. Claude Code asks once whether you trust the folder. Say yes: the folder's settings only apply after that.
3. In the session, run `/mcp`, pick **tazrim** and choose **Authenticate**. You can also run `claude mcp login tazrim`.
4. A browser opens on Tazrim's approve page. Sign in if needed and approve with your passkey or password. Only admins can approve.
5. Ask your question.

Sign-in needs an interactive session. `claude -p` cannot do it.

From then on, start the session like this:

```bash
claude --strict-mcp-config --mcp-config .mcp.json
```

This keeps your other MCP servers and connectors (email and calendar, for example) out of the session. Without it they would still be available there.

The template (`.mcp.json`, `.claude/settings.json` and `CLAUDE.md`) allows only the Tazrim tools and removes the built-in ones: shell, reading and writing files, web, sub-agents and so on. `CLAUDE.md` tells the assistant to answer only from the tools, to say the period of every answer and to repeat the tools' notes.

These deny rules are not a hard sandbox. They remove tools from the session. They do not isolate your machine.

To reach it from the phone, use Claude Code's remote control to open the session from the Claude app.

If sign-in is off (development on demo data, `TAZRIM_AUTH=off`), the computer needs no approval.

## Claude Desktop

Claude Desktop connects through the `mcp-remote` bridge. Add this to its config file, `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "tazrim": {
      "command": "npx",
      "args": ["mcp-remote", "http://localhost:3000/api/mcp"]
    }
  }
}
```

Restart Claude Desktop. The first time, a browser opens on the same approve page. This needs Node.js, because of `npx`.

## Local models

A local model is the only way to keep everything on your computer. Smaller models make more mistakes, so check important numbers in the app.

Apps such as LM Studio, or an MCP-capable client for Ollama, connect through the same bridge:

```bash
npx mcp-remote http://localhost:3000/api/mcp
```

`mcp-remote` opens the same browser approval. Use it as the command of the MCP server in the app's settings.

## The tools

- `list_accounts`: the accounts and the dates their data covers. No numbers.
- `list_categories`: the category names and their kind.
- `monthly_totals`: income, expenses and net per month.
- `spending_by_category`: totals per category, optionally against another period.
- `compare_periods`: two periods side by side, with the difference explained by category. The parts add up to the difference.
- `search_transactions`: rows by text, date, account, category or amount, at most 100.
- `list_recurring`: recurring charges and income, and whether any went up.
- `list_unusual`: unusual transactions you have not dismissed, with the reason.
- `get_projection`: the expected balance month by month, the low point and the assumptions behind it.
- `project_what_if`: the projection with changes, next to the baseline. Nothing is saved.

Every answer carries notes, such as a month still in progress or missing statements.

Questions to try:

- Why were cards higher this month than last month?
- What if we spend 9,000 in Paris in August, and her salary comes back in September?
- Did any subscription go up?
- Is anything unusual this month?

## Limits in v1

- Read-only. The assistant cannot change categories or anything else.
- Only from the computer Tazrim runs on.
- No claude.ai or ChatGPT web connectors. They need a public address, and Tazrim does not open one.
- Other household members asking questions comes later.
