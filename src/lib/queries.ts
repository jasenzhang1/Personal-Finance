import "server-only";
import { connection } from "next/server";
import { getDb } from "./db";
import { claimStatus, SOMEONE, suggestMatches, type ClaimStatus, type MatchSuggestion } from "./reimbursement-logic";
import { payerName } from "./paybacks";
import { detectRecurring } from "./recurring";
import { addDays } from "./recurring";
import { monthEnd, shiftMonth, today, ym } from "./format";
import type { SummaryItem } from "./summary";

/* ---------------------------------------------------------------- types */

export interface Account {
  id: number;
  name: string;
  institution: string;
  type: "cash" | "credit" | "investment" | "loan" | "wallet" | "other";
  subtype: string | null;
  mask: string | null;
  balance: number;
  available_balance: number | null;
  credit_limit: number | null;
  source: string;
  hidden: number;
  updated_at: string;
  plaid_item_id: number | null;
  item_error: string | null;
  last_synced_at: string | null;
}

export interface Txn {
  id: number;
  account_id: number;
  date: string;
  name: string;
  merchant: string | null;
  amount: number;
  pending: number;
  notes: string | null;
  hidden: number;
  account_name: string;
  institution: string;
  account_type: string;
  category_id: number | null;
  category: string | null;
  icon: string | null;
  kind: "income" | "expense" | "transfer" | "reimbursement" | "investing" | null;
  group_name: string | null;
  owed: number;
  claim_count: number;
  matched_in: number;
}

export interface Category {
  id: number;
  name: string;
  group_name: string;
  icon: string;
  kind: string;
  /** The section's chosen color (see tagColors.ts), or null for the default. */
  color?: string | null;
}

/** Liabilities are stored as positive balances owed. */
export const isLiability = (type: string) => type === "credit" || type === "loan";

/** Left out everywhere: accounts you hid, and transactions you (or a rule) hid, like paying your own card. */
const VISIBLE = "account_hidden = 0 AND hidden = 0";

/* ---------------------------------------------------------------- accounts */

export async function getAccounts(): Promise<Account[]> {
  await connection();
  return getDb()
    .prepare(
      `SELECT a.*, i.error AS item_error, i.last_synced_at FROM accounts a
       LEFT JOIN plaid_items i ON i.id = a.plaid_item_id
       ORDER BY CASE a.type WHEN 'cash' THEN 0 WHEN 'wallet' THEN 1 WHEN 'credit' THEN 2 WHEN 'investment' THEN 3 WHEN 'loan' THEN 4 ELSE 5 END, a.balance DESC`,
    )
    .all() as Account[];
}

export function netWorthOf(accounts: Pick<Account, "type" | "balance" | "hidden">[]) {
  let assets = 0;
  let liabilities = 0;
  for (const a of accounts) {
    if (a.hidden) continue;
    if (isLiability(a.type)) liabilities += a.balance;
    else assets += a.balance;
  }
  return { assets, liabilities, netWorth: assets - liabilities };
}

/** Daily series built from balance snapshots, carrying each account's last known balance forward. */
export async function balanceHistory(days: number, filter: (type: string) => boolean = () => true) {
  await connection();
  const db = getDb();
  const end = today();
  const start = addDays(end, -days);
  const accounts = (db.prepare("SELECT id, type FROM accounts WHERE hidden = 0").all() as { id: number; type: string }[]).filter((a) =>
    filter(a.type),
  );
  if (!accounts.length) return [];
  const ids = accounts.map((a) => a.id);
  const snaps = db
    .prepare(`SELECT account_id, date, balance FROM balance_snapshots WHERE account_id IN (${ids.join(",")}) ORDER BY date`)
    .all() as { account_id: number; date: string; balance: number }[];
  const typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  const last = new Map<number, number>();
  let i = 0;
  // seed with the latest balance before the window
  while (i < snaps.length && snaps[i].date < start) {
    last.set(snaps[i].account_id, snaps[i].balance);
    i++;
  }
  const out: { date: string; assets: number; liabilities: number; value: number }[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    while (i < snaps.length && snaps[i].date <= d) {
      last.set(snaps[i].account_id, snaps[i].balance);
      i++;
    }
    let assets = 0;
    let liabilities = 0;
    for (const [id, bal] of last) {
      if (isLiability(typeOf.get(id)!)) liabilities += bal;
      else assets += bal;
    }
    if (last.size) out.push({ date: d, assets, liabilities, value: assets - liabilities });
  }
  return out;
}

/* ---------------------------------------------------------------- cash flow */

export interface PeriodSummary {
  income: number;
  spending: number; // your share
  grossSpending: number; // before friends pay you back
  owedToYou: number; // claims created on this period's expenses (not forgiven)
  net: number;
  savingsRate: number | null;
}

export async function periodSummary(from: string, to: string): Promise<PeriodSummary> {
  await connection();
  const r = getDb()
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN kind = 'income' THEN amount END), 0) AS income,
         COALESCE(SUM(CASE WHEN kind = 'expense' THEN -amount END), 0) AS gross,
         COALESCE(SUM(CASE WHEN kind = 'expense' THEN owed END), 0) AS owed
       FROM txn_view WHERE ${VISIBLE} AND date BETWEEN ? AND ?`,
    )
    .get(from, to) as { income: number; gross: number; owed: number };
  const spending = r.gross - r.owed;
  return {
    income: r.income,
    spending,
    grossSpending: r.gross,
    owedToYou: r.owed,
    net: r.income - spending,
    savingsRate: r.income > 0 ? (r.income - spending) / r.income : null,
  };
}

export const monthRange = (m: string) => [`${m}-01`, monthEnd(m)] as const;

export async function monthlyCashFlow(months: number, endMonth = ym(today())) {
  await connection();
  const start = `${shiftMonth(endMonth, -(months - 1))}-01`;
  const rows = getDb()
    .prepare(
      `SELECT substr(date, 1, 7) AS month,
         COALESCE(SUM(CASE WHEN kind = 'income' THEN amount END), 0) AS income,
         COALESCE(SUM(CASE WHEN kind = 'expense' THEN -amount - owed END), 0) AS spending
       FROM txn_view WHERE ${VISIBLE} AND date >= ? AND date <= ? GROUP BY month`,
    )
    .all(start, monthEnd(endMonth)) as { month: string; income: number; spending: number }[];
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return Array.from({ length: months }, (_, k) => {
    const m = shiftMonth(endMonth, k - (months - 1));
    const r = byMonth.get(m) ?? { income: 0, spending: 0 };
    return { month: m, income: r.income, spending: r.spending, net: r.income - r.spending };
  });
}

export interface CategorySpend {
  category_id: number;
  category: string;
  icon: string;
  group_name: string;
  amount: number;
  count: number;
}

export async function spendingByCategory(from: string, to: string): Promise<CategorySpend[]> {
  await connection();
  return getDb()
    .prepare(
      `SELECT category_id, category, icon, group_name, SUM(-amount - owed) AS amount, COUNT(*) AS count
       FROM txn_view WHERE ${VISIBLE} AND kind = 'expense' AND date BETWEEN ? AND ?
       GROUP BY category_id HAVING SUM(-amount - owed) > 0.005 ORDER BY SUM(-amount - owed) DESC`,
    )
    .all(from, to) as CategorySpend[];
}

export async function incomeBySource(from: string, to: string) {
  await connection();
  return getDb()
    .prepare(
      `SELECT COALESCE(merchant, name) AS source, category, icon, SUM(amount) AS amount, COUNT(*) AS count, MAX(date) AS last_date
       FROM txn_view WHERE ${VISIBLE} AND kind = 'income' AND date BETWEEN ? AND ?
       GROUP BY COALESCE(merchant, name), category ORDER BY SUM(amount) DESC`,
    )
    .all(from, to) as { source: string; category: string; icon: string; amount: number; count: number; last_date: string }[];
}

export async function topMerchants(from: string, to: string, limit = 8) {
  await connection();
  return getDb()
    .prepare(
      `SELECT COALESCE(merchant, name) AS merchant, MAX(icon) AS icon, SUM(-amount - owed) AS amount, COUNT(*) AS count
       FROM txn_view WHERE ${VISIBLE} AND kind = 'expense' AND date BETWEEN ? AND ?
       GROUP BY COALESCE(merchant, name) HAVING SUM(-amount - owed) > 0 ORDER BY SUM(-amount - owed) DESC LIMIT ?`,
    )
    .all(from, to, limit) as { merchant: string; icon: string; amount: number; count: number }[];
}

/* ---------------------------------------------------------------- transactions */

export interface TxnFilter {
  q?: string;
  account?: number;
  category?: number;
  month?: string;
  type?: "in" | "out" | "shared" | "uncategorized" | "unlinked";
  /** Which table: expenses, revenue, transfers & friend paybacks, or everything. */
  view?: TxnView;
  limit?: number;
}

export type TxnView = "expenses" | "revenue" | "other" | "all" | "hidden";
export const TXN_VIEWS: TxnView[] = ["expenses", "revenue", "other", "all", "hidden"];

export async function listTransactions(f: TxnFilter = {}): Promise<Txn[]> {
  await connection();
  const where: string[] = [f.view === "hidden" ? "account_hidden = 0 AND hidden = 1" : VISIBLE];
  const args: (string | number)[] = [];
  if (f.q) {
    where.push("(name LIKE ? OR merchant LIKE ? OR notes LIKE ? OR category LIKE ? OR printf('%.2f', abs(amount)) LIKE ?)");
    const like = `%${f.q}%`;
    args.push(like, like, like, like, `${f.q.replace(/[$,]/g, "")}%`);
  }
  if (f.account) {
    where.push("account_id = ?");
    args.push(f.account);
  }
  if (f.category) {
    where.push("category_id = ?");
    args.push(f.category);
  }
  if (f.month) {
    where.push("date BETWEEN ? AND ?");
    args.push(...monthRange(f.month));
  }
  // Paybacks (friends, work, store refunds) sit with expenses as money back, not with revenue.
  if (f.view === "expenses") where.push("kind IN ('expense', 'reimbursement')");
  if (f.view === "revenue") where.push("kind = 'income'");
  if (f.view === "other") where.push("(kind IS NULL OR kind IN ('transfer', 'investing'))");
  if (f.type === "in") where.push("amount > 0");
  if (f.type === "out") where.push("amount < 0");
  if (f.type === "shared") where.push("claim_count > 0");
  if (f.type === "uncategorized") where.push("category = 'Uncategorized'");
  if (f.type === "unlinked") where.push("kind = 'reimbursement' AND amount - matched_in > 0.005");
  return getDb()
    .prepare(`SELECT * FROM txn_view WHERE ${where.join(" AND ")} ORDER BY date DESC, id DESC LIMIT ?`)
    .all(...args, f.limit ?? 500) as Txn[];
}

export async function getCategories(): Promise<Category[]> {
  await connection();
  return getDb()
    .prepare("SELECT c.*, g.color FROM categories c LEFT JOIN group_colors g ON g.name = c.group_name ORDER BY c.sort")
    .all() as Category[];
}

/* ---------------------------------------------------------------- reimbursements */

export interface Claim {
  id: number;
  expense_txn_id: number;
  person_id: number;
  person: string;
  aliases: string;
  amount: number;
  received: number;
  remaining: number;
  note: string | null;
  /** What was owed before you closed it and kept the rest as your share; null if never closed that way. */
  full_amount: number | null;
    stored_status: "open" | "settled" | "forgiven";
  status: ClaimStatus;
  created_at: string;
  closed_at: string | null;
  expense_date: string;
  expense_name: string;
  expense_amount: number;
  expense_icon: string | null;
  expense_category: string | null;
  account_name: string;
  payments: { txn_id: number; date: string; name: string; amount: number; notes: string | null }[];
  age_days: number;
}

export async function listClaims(): Promise<Claim[]> {
  await connection();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, c.status AS stored_status, t.date AS expense_date, COALESCE(t.merchant, t.name) AS expense_name,
              t.amount AS expense_amount, t.icon AS expense_icon, t.category AS expense_category, t.account_name
       FROM claim_view c JOIN txn_view t ON t.id = c.expense_txn_id
       ORDER BY t.date DESC, c.id DESC`,
    )
    .all() as Omit<Claim, "status" | "remaining" | "payments" | "age_days">[];
  const pays = db
    .prepare(
      `SELECT m.reimbursement_id, t.id AS txn_id, t.date, COALESCE(t.merchant, t.name) AS name, m.amount, t.notes
       FROM reimbursement_matches m JOIN transactions t ON t.id = m.payment_txn_id ORDER BY t.date`,
    )
    .all() as { reimbursement_id: number; txn_id: number; date: string; name: string; amount: number; notes: string | null }[];
  const now = Date.parse(today());
  return rows.map((r) => {
    const status = claimStatus(r.amount, r.received, r.stored_status);
    return {
      ...r,
      status,
      remaining: status === "resolved" || status === "forgiven" ? 0 : Math.max(0, r.amount - r.received),
      payments: pays.filter((p) => p.reimbursement_id === r.id),
      age_days: Math.round((now - Date.parse(r.expense_date)) / 86_400_000),
    };
  });
}

export async function getPeople() {
  await connection();
  // "Not sure yet" holds flagged expenses until a payback names who paid; it isn't a person to pick.
  return getDb().prepare("SELECT * FROM people WHERE name != ? ORDER BY name").all(SOMEONE) as { id: number; name: string; aliases: string }[];
}

/** Incoming money that could be someone paying you back. */
export async function candidatePayments(): Promise<(Txn & { remaining: number })[]> {
  await connection();
  const rows = getDb()
    .prepare(
      `SELECT * FROM txn_view
       WHERE ${VISIBLE} AND amount > 0 AND amount - matched_in > 0.005
         AND (kind IN ('reimbursement') OR category IN ('Other Income', 'Refunds', 'Uncategorized', 'Side Income'))
         AND date >= date('now', '-180 days')
       ORDER BY date DESC`,
    )
    .all() as Txn[];
  return rows.map((t) => ({ ...t, remaining: Math.round((t.amount - t.matched_in) * 100) / 100 }));
}

/** Money you labeled "Reimbursement" that isn't linked to a purchase yet (any date), for the drag-to-link tray. */
export type UnlinkedPayback = Txn & { remaining: number; payer: string };
export async function unlinkedPaybacks(): Promise<UnlinkedPayback[]> {
  await connection();
  const rows = getDb()
    .prepare(
      `SELECT * FROM txn_view
       WHERE ${VISIBLE} AND kind = 'reimbursement' AND amount > 0 AND amount - matched_in > 0.005
       ORDER BY date DESC, id DESC`,
    )
    .all() as Txn[];
  return rows.map((t) => ({ ...t, remaining: Math.round((t.amount - t.matched_in) * 100) / 100, payer: payerName(t) }));
}

export async function matchSuggestions(): Promise<MatchSuggestion[]> {
  const claims = (await listClaims()).filter((c) => c.status === "outstanding" || c.status === "partial");
  const payments = await candidatePayments();
  return suggestMatches(
    claims.map((c) => ({
      id: c.id,
      personName: c.person === SOMEONE ? "" : c.person,
      aliases: c.aliases.split(",").filter(Boolean),
      remaining: c.remaining,
      expenseDate: c.expense_date,
      expenseLabel: `${c.expense_name} ${c.note ?? ""}`,
    })),
    payments.map((p) => ({ id: p.id, date: p.date, remaining: p.remaining, text: `${p.name} ${p.merchant ?? ""} ${p.notes ?? ""}` })),
  );
}

/* ---------------------------------------------------------------- budgets */

export async function budgetsForMonth(month: string) {
  await connection();
  const [from, to] = monthRange(month);
  return getDb()
    .prepare(
      `SELECT c.id AS category_id, c.name AS category, c.icon, c.group_name, b.amount AS budget,
         COALESCE((SELECT SUM(-amount - owed) FROM txn_view t WHERE t.category_id = c.id AND t.account_hidden = 0 AND t.hidden = 0 AND t.date BETWEEN ? AND ?), 0) AS spent
       FROM categories c LEFT JOIN budgets b ON b.category_id = c.id
       WHERE c.kind = 'expense' ORDER BY c.sort`,
    )
    .all(from, to) as { category_id: number; category: string; icon: string; group_name: string; budget: number | null; spent: number }[];
}

/* ---------------------------------------------------------------- recurring */

export async function recurring() {
  await connection();
  const rows = getDb()
    .prepare(
      `SELECT date, COALESCE(merchant, name) AS merchant, amount, category FROM txn_view
       WHERE ${VISIBLE} AND amount < 0 AND kind = 'expense' AND date >= date('now', '-400 days')`,
    )
    .all() as { date: string; merchant: string; amount: number; category: string }[];
  return detectRecurring(rows, today());
}

/* ---------------------------------------------------------------- investments */

export async function holdings() {
  await connection();
  return getDb()
    .prepare(
      `SELECT h.id, h.quantity, h.cost_basis, h.value, s.ticker, s.name, s.type, s.price, a.name AS account_name, a.institution, a.id AS account_id
       FROM holdings h JOIN securities s ON s.id = h.security_id JOIN accounts a ON a.id = h.account_id
       WHERE a.hidden = 0 ORDER BY h.value DESC`,
    )
    .all() as {
    id: number;
    quantity: number;
    cost_basis: number | null;
    value: number;
    ticker: string | null;
    name: string;
    type: string;
    price: number | null;
    account_name: string;
    institution: string;
    account_id: number;
  }[];
}

export async function investmentIncome(from: string, to: string) {
  await connection();
  return (
    getDb()
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS v FROM txn_view WHERE ${VISIBLE} AND category IN ('Dividends', 'Interest') AND date BETWEEN ? AND ?`,
      )
      .get(from, to) as { v: number }
  ).v;
}

export async function hasAnyAccounts() {
  await connection();
  return ((getDb().prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number }).n ?? 0) > 0;
}

/** Cumulative "your share" spending by day of month, this month vs last. */
export async function spendingPace(month: string) {
  await connection();
  const prevMonth = shiftMonth(month, -1);
  const rows = getDb()
    .prepare(
      `SELECT date, SUM(-amount - owed) AS amount FROM txn_view
       WHERE ${VISIBLE} AND kind = 'expense' AND date BETWEEN ? AND ? GROUP BY date`,
    )
    .all(`${prevMonth}-01`, monthEnd(month)) as { date: string; amount: number }[];
  const by = new Map(rows.map((r) => [r.date, r.amount]));
  const todayStr = today();
  const lastDay = Number(monthEnd(month).slice(8));
  const prevLast = Number(monthEnd(prevMonth).slice(8));
  let cur = 0;
  let prev = 0;
  const out: { day: number; current: number | null; previous: number | null }[] = [];
  for (let d = 1; d <= Math.max(lastDay, prevLast); d++) {
    const dd = String(d).padStart(2, "0");
    const curDate = `${month}-${dd}`;
    cur += by.get(curDate) ?? 0;
    prev += by.get(`${prevMonth}-${dd}`) ?? 0;
    out.push({
      day: d,
      current: d <= lastDay && curDate <= todayStr ? Math.round(cur) : null,
      previous: d <= prevLast ? Math.round(prev) : null,
    });
  }
  return out;
}

export interface RuleRow {
  id: number;
  match_text: string;
  rename_to: string | null;
  hide: number;
  direction: "in" | "out" | null;
  account_id: number | null;
  account: string | null;
  category: string;
  icon: string;
  category_id: number;
}

export async function getRules() {
  await connection();
  return getDb()
    .prepare(
      `SELECT r.id, r.match_text, r.rename_to, r.hide, r.direction, r.account_id, a.institution || ' · ' || a.name AS account,
         c.name AS category, c.icon, c.id AS category_id
       FROM rules r JOIN categories c ON c.id = r.category_id LEFT JOIN accounts a ON a.id = r.account_id
       ORDER BY r.hide DESC, r.created_at DESC, r.id DESC`,
    )
    .all() as RuleRow[];
}

/* ---------------------------------------------------------------- monthly summary */

/**
 * Every expense (your share) or revenue transaction in a date range, with its tag.
 * Amounts are positive for money spent (expenses) or received (revenue); refunds come out negative.
 */
export async function summaryItems(from: string, to: string, view: "expenses" | "revenue"): Promise<SummaryItem[]> {
  await connection();
  const amount = view === "expenses" ? "-amount - owed" : "amount";
  return getDb()
    .prepare(
      `SELECT id, date, COALESCE(merchant, name) AS merchant, notes AS item, ROUND(${amount}, 2) AS amount,
         category_id, category, icon, group_name, account_name AS account
       FROM txn_view
       WHERE ${VISIBLE} AND kind = ? AND date BETWEEN ? AND ? AND abs(${amount}) > 0.004
       ORDER BY date, id`,
    )
    .all(view === "expenses" ? "expense" : "income", from, to) as SummaryItem[];
}

/** Totals per tag per month for one calendar year (feeds the spreadsheet-style grid). */
export async function yearTagCells(year: number, view: "expenses" | "revenue") {
  await connection();
  const amount = view === "expenses" ? "-amount - owed" : "amount";
  return getDb()
    .prepare(
      `SELECT category_id, CAST(substr(date, 6, 2) AS INTEGER) AS month, SUM(${amount}) AS amount
       FROM txn_view
       WHERE ${VISIBLE} AND kind = ? AND date BETWEEN ? AND ?
       GROUP BY category_id, month`,
    )
    .all(view === "expenses" ? "expense" : "income", `${year}-01-01`, `${year}-12-31`) as { category_id: number; month: number; amount: number }[];
}

export interface TagWithUsage extends Category {
  sort: number;
  txn_count: number;
}

/** All tags with how many transactions use each (for the tag manager). */
export async function getTagsWithUsage(): Promise<TagWithUsage[]> {
  await connection();
  return getDb()
    .prepare(
      `SELECT c.*, g.color, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS txn_count
       FROM categories c LEFT JOIN group_colors g ON g.name = c.group_name ORDER BY c.sort, c.id`,
    )
    .all() as TagWithUsage[];
}

/** Net money moved into investments each month of a year (out of your accounts = positive). */
export async function yearInvesting(year: number): Promise<number[]> {
  await connection();
  const rows = getDb()
    .prepare(
      `SELECT CAST(substr(date, 6, 2) AS INTEGER) AS month, SUM(-amount) AS amount FROM txn_view
       WHERE ${VISIBLE} AND kind = 'investing' AND date BETWEEN ? AND ? GROUP BY month`,
    )
    .all(`${year}-01-01`, `${year}-12-31`) as { month: number; amount: number }[];
  const out = Array(12).fill(0);
  rows.forEach((r) => (out[r.month - 1] = Math.round(r.amount * 100) / 100));
  return out;
}

/** Your tagging history, for suggesting rules: what you tagged by hand, per place. */
export async function taggingHistory() {
  await connection();
  return getDb()
    .prepare(
      `SELECT COALESCE(merchant, name) AS merchant, category_id, category, icon, kind, reviewed, account_id
       FROM txn_view WHERE ${VISIBLE} AND category_id IS NOT NULL`,
    )
    .all() as { merchant: string; category_id: number; category: string; icon: string; kind: string; reviewed: number; account_id: number }[];
}
