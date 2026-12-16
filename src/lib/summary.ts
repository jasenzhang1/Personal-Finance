/**
 * Monthly summary math: totals per tag, each tag's purchases in date order (for the stacked
 * columns), which places cost the most, and the tag-by-month grid. Pure, so it's easy to test.
 */

export interface SummaryItem {
  id: number;
  date: string; // YYYY-MM-DD
  merchant: string;
  item: string | null; // your note / description
  amount: number; // positive = spent (expenses) or received (revenue); a refund is negative
  category_id: number;
  category: string;
  icon: string;
  group_name: string;
  account: string;
}

export interface TagStack {
  category_id: number;
  category: string;
  icon: string;
  group_name: string;
  total: number;
  count: number;
  /** Oldest first: the first one is drawn at the bottom of the column. */
  items: SummaryItem[];
}

const byDate = (a: SummaryItem, b: SummaryItem) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** One column per tag, biggest total first, each holding its purchases in date order. */
export function buildTagStacks(items: SummaryItem[]): TagStack[] {
  const m = new Map<number, TagStack>();
  for (const it of [...items].sort(byDate)) {
    const s = m.get(it.category_id) ?? {
      category_id: it.category_id,
      category: it.category,
      icon: it.icon,
      group_name: it.group_name,
      total: 0,
      count: 0,
      items: [],
    };
    s.total = round2(s.total + it.amount);
    s.count++;
    s.items.push(it);
    m.set(it.category_id, s);
  }
  return [...m.values()].filter((s) => Math.abs(s.total) > 0.004).sort((a, b) => b.total - a.total);
}

export interface PlaceTotal {
  merchant: string;
  total: number;
  count: number;
  first: string;
  last: string;
}

/** Which places cost the most within a tag. */
export function placeTotals(items: SummaryItem[]): PlaceTotal[] {
  const m = new Map<string, PlaceTotal>();
  for (const it of [...items].sort(byDate)) {
    const key = it.merchant.trim().toLowerCase();
    const p = m.get(key) ?? { merchant: it.merchant, total: 0, count: 0, first: it.date, last: it.date };
    p.total = round2(p.total + it.amount);
    p.count++;
    p.last = it.date;
    m.set(key, p);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.merchant.localeCompare(b.merchant));
}

/** A "nice" axis top: the next 1, 2, 2.5 or 5 x 10^n at or above the value. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * p >= v - 1e-9) return f * p;
  return 10 * p;
}

export interface GridRow {
  type: "tag" | "subtotal";
  category_id?: number;
  label: string;
  icon?: string;
  group: string;
  months: number[]; // 12 values, January..December
  total: number;
}

/**
 * The spreadsheet-style table: a row per tag with a total for each month, tags kept together by
 * group, and a subtotal under any group with more than one tag. Tags with nothing all year are left out.
 */
export function buildYearGrid(
  cells: { category_id: number; month: number; amount: number }[],
  tags: { id: number; name: string; icon: string; group_name: string }[],
): { rows: GridRow[]; totals: number[]; total: number } {
  const byTag = new Map<number, number[]>();
  for (const c of cells) {
    const arr = byTag.get(c.category_id) ?? Array(12).fill(0);
    arr[c.month - 1] = round2(arr[c.month - 1] + c.amount);
    byTag.set(c.category_id, arr);
  }
  const groups = new Map<string, GridRow[]>();
  for (const t of tags) {
    const months = byTag.get(t.id);
    if (!months || months.every((v) => Math.abs(v) < 0.005)) continue;
    const row: GridRow = { type: "tag", category_id: t.id, label: t.name, icon: t.icon, group: t.group_name, months, total: round2(months.reduce((a, b) => a + b, 0)) };
    groups.set(t.group_name, [...(groups.get(t.group_name) ?? []), row]);
  }
  const rows: GridRow[] = [];
  for (const [group, rs] of groups) {
    rows.push(...rs);
    if (rs.length > 1) {
      const months = Array.from({ length: 12 }, (_, i) => round2(rs.reduce((s, r) => s + r.months[i], 0)));
      rows.push({ type: "subtotal", label: group, group, months, total: round2(months.reduce((a, b) => a + b, 0)) });
    }
  }
  const tagRows = rows.filter((r) => r.type === "tag");
  const totals = Array.from({ length: 12 }, (_, i) => round2(tagRows.reduce((s, r) => s + r.months[i], 0)));
  return { rows, totals, total: round2(totals.reduce((a, b) => a + b, 0)) };
}
