import type { Database } from "./sqlite";

/**
 * "Is everything accounted for?" Every transaction from every statement lands in exactly one
 * bucket, and the check lists what still needs you: no tag, a payback not linked, a transfer
 * whose other side is missing, a gap in a bank feed, a possible duplicate.
 */

export type Bucket = "spend" | "payback" | "income" | "investing" | "transfer" | "hidden" | "untagged";

export const BUCKETS: { key: Bucket; label: string; hint: string }[] = [
  { key: "spend", label: "Spending", hint: "Purchases and refunds, counted in your spending" },
  { key: "payback", label: "Paybacks", hint: "Friends, work and stores paying you back" },
  { key: "income", label: "Income", hint: "Paychecks and other money that's yours to keep" },
  { key: "investing", label: "Investing", hint: "Money moved to and from investments" },
  { key: "transfer", label: "Transfers (shown)", hint: "Moving your own money, not counted" },
  { key: "hidden", label: "Hidden", hint: "Left out on purpose, e.g. paying your own card" },
  { key: "untagged", label: "Needs a tag", hint: "Not counted anywhere until you tag it" },
];

export function bucketOf(t: { hidden: number; kind: string | null; category: string | null }): Bucket {
  if (t.hidden) return "hidden";
  if (!t.kind || t.category === "Uncategorized") return "untagged";
  if (t.kind === "expense") return "spend";
  if (t.kind === "reimbursement") return "payback";
  if (t.kind === "income") return "income";
  if (t.kind === "investing") return "investing";
  return "transfer";
}

export interface MonthRow {
  month: string;
  total: number;
  counts: Record<Bucket, number>;
}

export interface Gap {
  account: string;
  accountId: number;
  from: string;
  to: string;
  days: number;
}

export interface TxnRef {
  id: number;
  date: string;
  name: string;
  amount: number;
  account: string;
}

export interface AuditResult {
  year: string;
  total: number;
  months: MonthRow[];
  totals: Record<Bucket, number>;
  attention: { key: string; label: string; count: number; amount: number; href: string; hint: string }[];
  gaps: Gap[];
  duplicates: [TxnRef, TxnRef][];
  loneTransfers: TxnRef[];
}

const empty = (): Record<Bucket, number> => ({ spend: 0, payback: 0, income: 0, investing: 0, transfer: 0, hidden: 0, untagged: 0 });
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Stretches where an account that's normally busy has no transactions at all: a feed or statement is missing. */
export function findGaps(dates: string[], opts: { minDays?: number; factor?: number } = {}): { from: string; to: string; days: number }[] {
  const d = [...new Set(dates)].sort();
  if (d.length < 8) return [];
  const steps = d.slice(1).map((x, i) => days(d[i], x));
  const median = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  const limit = Math.max(opts.minDays ?? 21, (opts.factor ?? 6) * median);
  const out: { from: string; to: string; days: number }[] = [];
  steps.forEach((s, i) => s >= limit && out.push({ from: d[i], to: d[i + 1], days: s }));
  return out;
}

export function auditYear(db: Database, year: string): AuditResult {
  const rows = db
    .prepare(
      `SELECT id, date, COALESCE(merchant, name) AS name, amount, hidden, kind, category, category_id, account_id, account_name,
              pending, matched_in, (SELECT x.external_id FROM transactions x WHERE x.id = txn_view.id) AS external_id
       FROM txn_view WHERE account_hidden = 0 AND date BETWEEN ? AND ? ORDER BY date`,
    )
    .all(`${year}-01-01`, `${year}-12-31`) as {
    id: number;
    date: string;
    name: string;
    amount: number;
    hidden: number;
    kind: string | null;
    category: string | null;
    category_id: number | null;
    account_id: number;
    account_name: string;
    pending: number;
    matched_in: number;
    external_id: string | null;
  }[];

  const byMonth = new Map<string, MonthRow>();
  const totals = empty();
  for (const t of rows) {
    const m = t.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, { month: m, total: 0, counts: empty() });
    const b = bucketOf(t);
    byMonth.get(m)!.counts[b]++;
    byMonth.get(m)!.total++;
    totals[b]++;
  }

  const sum = (xs: typeof rows) => Math.round(xs.reduce((s, t) => s + Math.abs(t.amount), 0) * 100) / 100;
  const untagged = rows.filter((t) => bucketOf(t) === "untagged");
  const unlinked = rows.filter((t) => !t.hidden && t.kind === "reimbursement" && t.amount - t.matched_in > 0.005);
  const catchAll = rows.filter((t) => !t.hidden && t.category === "Other Income");
  const shownTransfers = rows.filter((t) => bucketOf(t) === "transfer");
  const pending = rows.filter((t) => !t.hidden && t.pending);
  const otherIncomeId = catchAll[0]?.category_id;

  // Moving money between your own accounts shows up twice. If only one side is here, a statement is missing.
  const ref = (t: (typeof rows)[number]): TxnRef => ({ id: t.id, date: t.date, name: t.name, amount: t.amount, account: t.account_name });
  const all = db
    .prepare("SELECT id, date, amount, account_id FROM transactions WHERE date BETWEEN date(?, '-7 days') AND date(?, '+7 days')")
    .all(`${year}-01-01`, `${year}-12-31`) as { id: number; date: string; amount: number; account_id: number }[];
  const byAmount = new Map<string, typeof all>();
  for (const t of all) {
    const k = Math.abs(t.amount).toFixed(2);
    byAmount.set(k, [...(byAmount.get(k) ?? []), t]);
  }
  const loneTransfers = rows
    .filter((t) => (t.hidden || t.kind === "transfer") && Math.abs(t.amount) >= 1)
    .filter((t) => !(byAmount.get(Math.abs(t.amount).toFixed(2)) ?? []).some((o) => o.account_id !== t.account_id && Math.abs(days(t.date, o.date)) <= 6))
    .map(ref);

  // The same charge twice: once from the bank feed and once from an imported statement, or pending and posted.
  const duplicates: [TxnRef, TxnRef][] = [];
  const visible = rows.filter((t) => !t.hidden);
  const groups = new Map<string, typeof rows>();
  for (const t of visible) {
    const k = `${t.account_id}|${t.amount.toFixed(2)}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  groups.forEach((g) => {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const a = g[i];
        const b = g[j];
        if (Math.abs(days(a.date, b.date)) > 3) continue;
        const csv = (t: typeof a) => (t.external_id ?? "").startsWith("fp-");
        if (csv(a) !== csv(b) || a.pending !== b.pending) duplicates.push([ref(a), ref(b)]);
      }
    }
  });

  const gaps: Gap[] = [];
  const accounts = db.prepare("SELECT id, name, institution FROM accounts WHERE hidden = 0").all() as { id: number; name: string; institution: string }[];
  for (const a of accounts) {
    const dates = (db.prepare("SELECT date FROM transactions WHERE account_id = ? ORDER BY date").all(a.id) as { date: string }[]).map((r) => r.date);
    for (const g of findGaps(dates)) {
      if (g.to < `${year}-01-01` || g.from > `${year}-12-31`) continue;
      gaps.push({ account: `${a.institution} · ${a.name}`, accountId: a.id, ...g });
    }
  }

  const attention = [
    { key: "untagged", label: "Need a tag", list: untagged, href: `/transactions?view=all&type=uncategorized`, hint: "Not counted as spending or income until tagged." },
    { key: "unlinked", label: "Paybacks not linked to a purchase", list: unlinked, href: `/transactions?view=expenses&type=unlinked`, hint: "Link each one to what it pays back." },
    {
      key: "catchall",
      label: "Money in tagged only \"Other Income\"",
      list: catchAll,
      href: otherIncomeId ? `/transactions?view=revenue&category=${otherIncomeId}` : "/transactions?view=revenue",
      hint: "Say whether each is income or a payback.",
    },
    { key: "transfers", label: "Transfers still showing", list: shownTransfers, href: `/transactions?view=other`, hint: "Hide them, or tag them if they're really spending." },
    { key: "pending", label: "Pending", list: pending, href: `/transactions?view=all`, hint: "Will update once the bank posts them." },
  ]
    .filter((x) => x.list.length)
    .map(({ list, ...x }) => ({ ...x, count: list.length, amount: sum(list) }));

  return {
    year,
    total: rows.length,
    months: [...byMonth.values()],
    totals,
    attention,
    gaps,
    duplicates,
    loneTransfers,
  };
}

/* ------------------------------------------------------------ statement check */

export interface StatementLine {
  date: string;
  name: string;
  amount: number;
}

export interface StatementCheck {
  from: string;
  to: string;
  statementLines: number;
  matched: number;
  /** On the statement but not in the app. */
  missing: StatementLine[];
  /** In the app for this account and period, but not on the statement. */
  extra: TxnRef[];
  statementTotal: number;
  appTotal: number;
}

/** Line up a statement against what the app has for one account: same amount, within a few days. Pure. */
export function compareStatement(lines: StatementLine[], app: TxnRef[], slackDays = 4): Omit<StatementCheck, "from" | "to"> & { from: string; to: string } {
  const sorted = [...lines].sort((a, b) => a.date.localeCompare(b.date));
  const from = sorted[0]?.date ?? "";
  const to = sorted[sorted.length - 1]?.date ?? "";
  const used = new Set<number>();
  const missing: StatementLine[] = [];
  let matched = 0;
  for (const l of sorted) {
    let best: TxnRef | undefined;
    for (const t of app) {
      if (used.has(t.id) || Math.abs(t.amount - l.amount) > 0.005) continue;
      const gap = Math.abs(days(l.date, t.date));
      if (gap > slackDays) continue;
      if (!best || gap < Math.abs(days(l.date, best.date))) best = t;
    }
    if (best) {
      used.add(best.id);
      matched++;
    } else missing.push(l);
  }
  const extra = app.filter((t) => !used.has(t.id) && t.date >= from && t.date <= to);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    from,
    to,
    statementLines: lines.length,
    matched,
    missing,
    extra,
    statementTotal: r2(lines.reduce((s, l) => s + l.amount, 0)),
    appTotal: r2(app.filter((t) => t.date >= from && t.date <= to).reduce((s, t) => s + t.amount, 0)),
  };
}

export function checkStatement(db: Database, accountId: number, lines: StatementLine[]): StatementCheck {
  const dates = lines.map((l) => l.date).sort();
  const app = db
    .prepare(
      `SELECT t.id, t.date, COALESCE(t.merchant, t.name) AS name, t.amount, a.name AS account
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.account_id = ? AND t.date BETWEEN date(?, '-7 days') AND date(?, '+7 days')`,
    )
    .all(accountId, dates[0], dates[dates.length - 1]) as TxnRef[];
  return compareStatement(lines, app);
}
