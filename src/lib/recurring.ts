/** Detects subscriptions and bills from transaction history (pure, unit tested). */

export interface TxnLite {
  date: string;
  merchant: string;
  amount: number; // negative = outflow
  category?: string;
}

export type Frequency = "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";

export interface RecurringSeries {
  merchant: string;
  category?: string;
  frequency: Frequency;
  averageAmount: number; // positive
  lastAmount: number;
  lastDate: string;
  nextDate: string;
  occurrences: number;
  monthlyCost: number;
  priceChanged: boolean;
  previousAmount: number | null; // what it cost before the latest price change
}

const PERIODS: { f: Frequency; days: number; tol: number; perMonth: number }[] = [
  { f: "weekly", days: 7, tol: 2, perMonth: 52 / 12 },
  { f: "biweekly", days: 14, tol: 3, perMonth: 26 / 12 },
  { f: "monthly", days: 30.4, tol: 5, perMonth: 1 },
  { f: "quarterly", days: 91, tol: 10, perMonth: 1 / 3 },
  { f: "yearly", days: 365, tol: 20, perMonth: 1 / 12 },
];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function addDays(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return d.toISOString().slice(0, 10);
}

/** Monthly bills land on the same day of the month, not every 30.4 days. */
function addPeriod(date: string, f: Frequency, days: number) {
  const months = f === "monthly" ? 1 : f === "quarterly" ? 3 : f === "yearly" ? 12 : 0;
  if (!months) return addDays(date, days);
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

export function normalizeMerchant(m: string) {
  return m.toLowerCase().replace(/[^a-z]/g, "");
}

export function detectRecurring(txns: TxnLite[], today: string): RecurringSeries[] {
  const groups = new Map<string, TxnLite[]>();
  for (const t of txns) {
    if (t.amount >= 0) continue;
    const key = normalizeMerchant(t.merchant);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  const out: RecurringSeries[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = list.slice(1).map((t, i) => (Date.parse(t.date) - Date.parse(list[i].date)) / 86_400_000);
    const gap = median(gaps);
    const period = PERIODS.find((p) => Math.abs(gap - p.days) <= p.tol);
    if (!period) continue;
    // Most gaps must agree with the period, otherwise it's just a place you go often.
    const regular = gaps.filter((g) => Math.abs(g - period.days) <= period.tol * 1.5).length;
    if (regular / gaps.length < 0.75) continue;
    const need = period.f === "yearly" ? 2 : 3;
    if (list.length < need) continue;

    const amounts = list.map((t) => -t.amount);
    const avg = median(amounts);
    // Groceries at the same store every week vary wildly; real bills don't.
    const spread = Math.max(...amounts) - Math.min(...amounts);
    if (spread / avg > 0.35 && period.f !== "monthly") continue;
    if (spread / avg > 0.6) continue;

    const last = list[list.length - 1];
    let next = addPeriod(last.date, period.f, period.days);
    // Stale: we expected it a while ago and it never came -> probably cancelled.
    if (Date.parse(next) < Date.parse(today) - period.tol * 3 * 86_400_000) continue;
    while (next < today) next = addPeriod(next, period.f, period.days);

    // Price change: a bill that was steady, then moved to a new steady amount recently.
    // Variable bills (utilities) never had a steady price, so they don't count.
    let previousAmount: number | null = null;
    const lastAmt = -last.amount;
    let k = list.length - 1;
    while (k > 0 && Math.abs(-list[k - 1].amount - lastAmt) < 0.01) k--;
    if (k > 0) {
      const before = list.slice(0, k).map((t) => -t.amount);
      const steady = Math.max(...before) - Math.min(...before) < 0.01;
      const recent = Date.parse(today) - Date.parse(list[k].date) <= 180 * 86_400_000;
      if (steady && before.length >= 2 && recent) previousAmount = before[before.length - 1];
    }
    out.push({
      merchant: last.merchant,
      category: last.category,
      frequency: period.f,
      averageAmount: avg,
      lastAmount: -last.amount,
      lastDate: last.date,
      nextDate: next,
      occurrences: list.length,
      monthlyCost: (previousAmount != null ? lastAmt : avg) * period.perMonth,
      priceChanged: previousAmount != null,
      previousAmount,
    });
  }
  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}
