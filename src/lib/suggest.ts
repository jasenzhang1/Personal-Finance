/**
 * Learns from how you tag things: when you keep giving the same place the same tag,
 * suggest a rule so future transactions from there get it automatically.
 */

export interface TaggedRow {
  merchant: string;
  category_id: number;
  category: string;
  icon: string;
  kind: string;
  reviewed: number; // 1 = you chose this tag yourself
}

export interface RuleSuggestion {
  match_text: string;
  category_id: number;
  category: string;
  icon: string;
  /** Times you tagged this place with this tag yourself. */
  times: number;
  /** Other transactions from this place with a different tag that the rule would change. */
  wouldChange: number;
}

/** Tags that mean "I haven't decided", so they never become a rule. */
const UNDECIDED = new Set(["Uncategorized", "Other Income"]);

/** Venmo shows 'Sam Rivera "rent share"': the place is the person, not the note. */
const placeName = (m: string) => m.split('"')[0].trim() || m.trim();
const key = (m: string) => placeName(m).toLowerCase().replace(/\s+/g, " ");

export function suggestRules(rows: TaggedRow[], existingRules: { match_text: string; account_id?: number | null }[], opts = { minTimes: 2, agreement: 0.9 }): RuleSuggestion[] {
  const byPlace = new Map<string, { name: string; all: TaggedRow[]; mine: Map<number, { row: TaggedRow; n: number }> }>();
  for (const r of rows) {
    const k = key(r.merchant);
    if (k.length < 3) continue;
    const p = byPlace.get(k) ?? { name: placeName(r.merchant), all: [] as TaggedRow[], mine: new Map<number, { row: TaggedRow; n: number }>() };
    p.all.push(r);
    if (r.reviewed) {
      const e = p.mine.get(r.category_id) ?? { row: r, n: 0 };
      e.n++;
      p.mine.set(r.category_id, e);
    }
    byPlace.set(k, p);
  }
  const covered = (k: string) => existingRules.some((r) => !r.account_id && k.includes(r.match_text.trim().toLowerCase()));
  const out: RuleSuggestion[] = [];
  for (const [k, p] of byPlace) {
    if (covered(k)) continue;
    const choices = [...p.mine.values()].sort((a, b) => b.n - a.n);
    const total = choices.reduce((s, c) => s + c.n, 0);
    const top = choices[0];
    if (!top || top.n < opts.minTimes || top.n / total < opts.agreement) continue;
    if (UNDECIDED.has(top.row.category) || !["expense", "income", "investing"].includes(top.row.kind)) continue;
    out.push({
      match_text: p.name,
      category_id: top.row.category_id,
      category: top.row.category,
      icon: top.row.icon,
      times: top.n,
      wouldChange: p.all.filter((r) => r.category_id !== top.row.category_id).length,
    });
  }
  return out.sort((a, b) => b.times - a.times || a.match_text.localeCompare(b.match_text));
}
