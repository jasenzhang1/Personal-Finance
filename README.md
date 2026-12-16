# Ledgerly

## ▶ Open the app

1. Open a terminal in this folder (in VS Code: **Terminal → New Terminal**).
2. Run:
   ```bash
   npm run app
   ```
3. When it says **Ready**, go to **http://localhost:3000** in your browser.

Keep the terminal open while you use the app. Press **Ctrl + C** in it to stop.

`npm run app` prepares a fast version of the app first (about half a minute), then starts it. `npm run dev` also works and picks up code changes instantly, but every page is much slower: use it only when changing the code. Only one can run at a time.

> If it says a command or module is missing (after a fresh clone, or after pulling changes), run `npm install` once and try again. First time on a new computer? See [Getting started](#getting-started).

---

A private, self-hosted personal finance app. It brings every account into one place (SoFi, Bank of America, Venmo, PayPal, Fidelity, Robinhood, and more), shows what's coming in and going out, and does something the big apps don't do well: **it tracks money friends owe you**, matches their Venmo/Zelle paybacks to the original charge, and keeps those paybacks out of your income.

Your data lives in a SQLite file on your own machine. Nothing is sent anywhere except to Plaid when you link a bank.

## What's inside

| Page | What it does |
|---|---|
| **Dashboard** | Net worth and its 90-day trend, this month's money in and out (vs. the same point last month), spending pace, who owes you, top categories, recent transactions, upcoming bills. |
| **Expenses & Revenue** | Separate Expenses and Revenue tables (plus Transfers & investing, Everything and Hidden), each with its own Date column. Friend paybacks, work reimbursements and store refunds sit in Expenses as money back: link one to its purchase and it folds under it (click the arrow to expand). Search and filter, change a tag inline, or open a row to rename the place, add notes, create a rule, or **split it with friends**. |
| **Check everything** | Sorts every transaction into exactly one bucket, lists what still needs you (no tag, paybacks not linked, catch-all income), finds stretches where a bank feed is missing, transfers with one side missing and possible duplicates, and checks a downloaded statement line by line against the app. |
| **Monthly Summary** | A column per tag for the month, each stacked from its purchases (oldest at the bottom, newest on top). Hover a block to see the purchase; click a column to see which places cost the most and every purchase in date order. Below it, a spreadsheet-style grid of each tag's total for every month of the year, with group subtotals. |
| **Cash flow** | Income vs. spending for 12 months, spending by category group, income sources, top merchants. Month or trailing-12-month view. |
| **Reimbursements** | Owed-to-you totals, a per-person balance with a one-click reminder message and a pre-filled Venmo request, every split with its status (*Outstanding*, *Partially paid*, *Paid back*, *Forgiven*), and a **match review queue** that pairs incoming payments with what they pay back. |
| **Investments** | Portfolio value over time, total gain against cost basis, allocation by asset class, holdings combined across brokerages, dividends and interest. |
| **Budgets** | Monthly limits per category with an "ahead of pace" warning. One click sets them from your last 3 months. |
| **Recurring** | Subscriptions and bills detected from history, with the next charge date and price-increase alerts ("Netflix ▲ was $15.49"). |
| **Accounts** | Link banks via Plaid, import CSV statements, add manual accounts (cash, car, a 401(k)), hide accounts from totals, see credit utilization. |
| **Tags & Rules** | Your own expense tags and revenue tags: add, rename, regroup or delete them any time (tags in the same group get a subtotal). Plus tagging rules, and friends' Venmo handles and nicknames so their payments are recognized. |

### How reimbursements work

1. You pay $120 for dinner on your card. Open it in **Transactions → Split with friends**, pick Alex and Maya, choose *Split evenly*. Each owes $40 and your spending for the month counts only your $40.
2. Alex Venmos you $40 with the note "sushi 🍣". Ledgerly scores every incoming payment against every open split: is it from that person (name, `@handle` or nickname), is it the exact amount, did it arrive soon after, does the note mention the place. Strong matches show up in **Reimbursements → Review matches**; *Match all confident* links them in one click.
3. Once linked, the $40 is re-categorized as *Reimbursement*: it is **not** counted as income, and Alex's split shows *Paid back* with the payment attached.
4. One payment can cover several splits ("here's for dinner and the Uber"), and one split can be paid in installments. Got paid in cash? *Mark paid*. Not worth chasing? *Forgive* it. Either way your history stays accurate.

## Getting started

Requires Node.js 22.13 or newer (it uses Node's built-in SQLite, so there is nothing native to compile). The app listens on `127.0.0.1` only, so it is reachable from this computer and nothing else.

```bash
npm install
cp .env.example .env.local      # then fill in the values below
npm run dev                     # http://localhost:3000
```

The first screen offers three paths: connect banks, import a statement, or **explore with demo data** (a realistic six months of a student's finances, removable in one click). You can also load it from the terminal with `npm run seed` and remove it with `npm run seed -- --clear`.

### Linking banks (Plaid)

1. Create a free account at [dashboard.plaid.com](https://dashboard.plaid.com) and copy your `client_id` and the **Sandbox** secret.
2. In `.env.local` set `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=sandbox`, and an `APP_SECRET` (it encrypts bank tokens at rest):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Restart, go to **Accounts → Connect an account**. In Sandbox, use the username `user_good` and password `pass_good`.
4. For your real accounts, request Production access in the Plaid dashboard (check their current pricing and limits), then switch `PLAID_ENV=production` and use the Production secret.

Add `investments` to `PLAID_PRODUCTS` or `PLAID_OPTIONAL_PRODUCTS` to pull brokerage holdings. Use **Sync accounts** in the sidebar to refresh; sync is incremental and keeps your edits (categories, notes, splits), including when a pending charge posts with a different amount.

### Venmo, and anything Plaid can't reach

Venmo personal accounts can't be linked reliably through any aggregator. Download a statement in the Venmo app (**Me → Settings → Statements → Download CSV**) and import it on the Accounts page. The importer also understands PayPal activity exports and ordinary bank or card CSVs (SoFi, Bank of America, Chase, Amex, Apple Card...). Re-importing an overlapping file is safe: duplicates are skipped.

### Security

- Plaid access tokens are encrypted with AES-256-GCM using `APP_SECRET`.
- Set `APP_PASSWORD` to require a password on every page. Do this before running the app anywhere other than your own computer.
- `data/` and `.env*` are git-ignored. Back up `data/finance.db` yourself.

## Development

```bash
npm test            # unit tests: reimbursement matching, recurring detection, CSV parsing, ledger math
npm run typecheck
npm run build && npm start
```

Stack: Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4, SQLite via Node's built-in `node:sqlite`, Recharts, Plaid.

```
src/
  app/                 pages and server actions (actions.ts)
  components/          UI: charts, transaction drawer, reimbursements board...
  lib/
    sqlite.ts          thin wrapper over node:sqlite
    db.ts              schema and views (txn_view computes "your share" of every expense)
    queries.ts         read-side analytics
    reimbursement-logic.ts  matching and status rules (pure, tested)
    recurring.ts       subscription detection (pure, tested)
    csv.ts             statement parsers (pure, tested)
    ingest.ts          import pipeline: rules, categorization, de-duplication
    plaid.ts           link, sync, investments
    demo.ts            demo data generator
```

Amounts are signed from your point of view: positive is money in, negative is money out (Plaid's sign is flipped on import). Credit card and loan balances are stored as positive amounts owed.

## Roadmap ideas

- Plaid webhooks for automatic background sync
- Goals (emergency fund, trip savings) and net worth milestones
- Shared bills with recurring splits (rent, utilities with a roommate)
- Export to CSV and tax-time reports
