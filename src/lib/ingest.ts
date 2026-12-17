import type { Database } from "./sqlite";
import crypto from "node:crypto";
import { guessCategory } from "./categories";
import { peerMemo, pickMerchant } from "./merchant";
import { resolveCategory } from "./db";
import { looksLikePayback } from "./paybacks";

export interface IncomingTxn {
  externalId?: string;
  date: string;
  name: string;
  merchant?: string;
  amount: number; // + in, - out
  pending?: boolean;
  notes?: string;
  category?: string; // explicit category name (wins over rules)
  /** Everything else the source sent about it, as JSON (shown under "What the bank says"). */
  details?: string;
}

export interface Rule {
  match_text: string;
  category_id: number;
  rename_to: string | null;
  hide: number;
  account_id: number | null;
  direction: "in" | "out" | null;
}

export function loadRules(db: Database): Rule[] {
  // Most specific first: rules tied to an account or direction, then longer match text.
  return db
    .prepare(
      `SELECT match_text, category_id, rename_to, hide, account_id, direction FROM rules
       ORDER BY (account_id IS NOT NULL) + (direction IS NOT NULL) DESC, length(match_text) DESC`,
    )
    .all() as Rule[];
}

/** Does a rule apply? Text is a case-insensitive "contains"; account and direction narrow it. */
export function ruleMatches(r: Pick<Rule, "match_text" | "account_id" | "direction">, t: { text: string; accountId: number; amount: number }) {
  if (r.account_id != null && r.account_id !== t.accountId) return false;
  if (r.direction === "in" && !(t.amount > 0)) return false;
  if (r.direction === "out" && !(t.amount < 0)) return false;
  return t.text.toLowerCase().includes(r.match_text.toLowerCase());
}

/** Picks merchant, tag and whether to hide a transaction: your rules first, then built-in guesses. */
export function categorize(db: Database, rules: Rule[], t: IncomingTxn, accountId = 0) {
  const picked = pickMerchant(t.name, t.merchant);
  const text = `${t.name} ${picked} ${t.notes ?? ""}`;
  const rule = rules.find((r) => ruleMatches(r, { text, accountId, amount: t.amount }));
  const merchant = rule?.rename_to || picked;
  // A hide rule always wins (e.g. paying your own card), and so does any tag rule you made.
  if (rule && (rule.hide || rule.category_id)) return { merchant, categoryId: rule.category_id, hidden: !!rule.hide };
  const categoryId = t.category
    ? resolveCategory(db, t.category, t.amount)
    : resolveCategory(db, guessCategory(`${t.name} ${merchant}`, t.amount), t.amount);
  // A friend paying you back, a work reimbursement or a store refund isn't income.
  if (t.amount > 0) {
    // Only override the catch-all tags (which may have been renamed), never a tag you picked.
    const generic = new Set(["Other Income", "Refunds", "Uncategorized"].map((n) => resolveCategory(db, n, t.amount)));
    const acct = db.prepare("SELECT type, institution FROM accounts WHERE id = ?").get(accountId) as { type: string; institution: string } | undefined;
    if (acct && (!categoryId || generic.has(categoryId)) && looksLikePayback({ name: t.name, merchant, amount: t.amount }, acct)) {
      return { merchant, categoryId: resolveCategory(db, "Reimbursement", t.amount), hidden: false };
    }
  }
  return { merchant, categoryId, hidden: false };
}

/** A stable id for rows that arrive without one (CSV), so re-importing a file doesn't duplicate. */
export function fingerprint(accountId: number, t: IncomingTxn, nth: number) {
  return (
    "fp-" +
    crypto.createHash("sha1").update(`${accountId}|${t.date}|${t.amount.toFixed(2)}|${t.name.trim().toLowerCase()}|${nth}`).digest("hex").slice(0, 20)
  );
}

export function insertTransactions(db: Database, accountId: number, txns: IncomingTxn[]) {
  const rules = loadRules(db);
  const exists = db.prepare("SELECT id FROM transactions WHERE external_id = ?");
  const insert = db.prepare(
    `INSERT INTO transactions (account_id, external_id, date, name, merchant, amount, category_id, pending, notes, hidden, details)
     VALUES (@accountId, @externalId, @date, @name, @merchant, @amount, @categoryId, @pending, @notes, @hidden, @details)`,
  );
  const seen = new Map<string, number>();
  let added = 0;
  let duplicates = 0;
  db.transaction(() => {
    for (const t of txns) {
      let externalId = t.externalId;
      if (!externalId) {
        // Two identical coffees on the same day are both real: number repeats within the file.
        const k = `${t.date}|${t.amount}|${t.name}`;
        const nth = (seen.get(k) ?? 0) + 1;
        seen.set(k, nth);
        externalId = fingerprint(accountId, t, nth);
      }
      if (exists.get(externalId)) {
        duplicates++;
        continue;
      }
      const { merchant, categoryId, hidden } = categorize(db, rules, t, accountId);
      insert.run({
        accountId,
        externalId,
        date: t.date,
        name: t.name,
        merchant,
        amount: Math.round(t.amount * 100) / 100,
        categoryId,
        pending: t.pending ? 1 : 0,
        notes: t.notes ?? peerMemo(t.name),
        hidden: hidden ? 1 : 0,
        details: t.details ?? null,
      });
      added++;
    }
  })();
  return { added, duplicates };
}

export function snapshotBalances(db: Database, date: string) {
  db.prepare(
    `INSERT INTO balance_snapshots (account_id, date, balance)
     SELECT id, ?, balance FROM accounts WHERE true
     ON CONFLICT(account_id, date) DO UPDATE SET balance = excluded.balance`,
  ).run(date);
}
