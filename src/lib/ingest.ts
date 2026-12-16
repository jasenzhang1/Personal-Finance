import type Database from "better-sqlite3";
import crypto from "node:crypto";
import { cleanMerchant, guessCategory } from "./categories";
import { categoryId } from "./db";

export interface IncomingTxn {
  externalId?: string;
  date: string;
  name: string;
  merchant?: string;
  amount: number; // + in, - out
  pending?: boolean;
  notes?: string;
  category?: string; // explicit category name (wins over rules)
}

interface Rule {
  match_text: string;
  category_id: number;
  rename_to: string | null;
}

export function loadRules(db: Database.Database): Rule[] {
  return db.prepare("SELECT match_text, category_id, rename_to FROM rules ORDER BY length(match_text) DESC").all() as Rule[];
}

/** Picks merchant + category for a transaction: user rules first, then built-in guesses. */
export function categorize(db: Database.Database, rules: Rule[], t: IncomingTxn) {
  const merchant = t.merchant || cleanMerchant(t.name);
  const hay = `${t.name} ${merchant} ${t.notes ?? ""}`.toLowerCase();
  if (t.category) return { merchant, categoryId: categoryId(db, t.category) };
  const rule = rules.find((r) => hay.includes(r.match_text.toLowerCase()));
  if (rule) return { merchant: rule.rename_to || merchant, categoryId: rule.category_id };
  return { merchant, categoryId: categoryId(db, guessCategory(`${t.name} ${merchant}`, t.amount)) };
}

/** A stable id for rows that arrive without one (CSV), so re-importing a file doesn't duplicate. */
export function fingerprint(accountId: number, t: IncomingTxn, nth: number) {
  return (
    "fp-" +
    crypto.createHash("sha1").update(`${accountId}|${t.date}|${t.amount.toFixed(2)}|${t.name.trim().toLowerCase()}|${nth}`).digest("hex").slice(0, 20)
  );
}

export function insertTransactions(db: Database.Database, accountId: number, txns: IncomingTxn[]) {
  const rules = loadRules(db);
  const exists = db.prepare("SELECT id FROM transactions WHERE external_id = ?");
  const insert = db.prepare(
    `INSERT INTO transactions (account_id, external_id, date, name, merchant, amount, category_id, pending, notes)
     VALUES (@accountId, @externalId, @date, @name, @merchant, @amount, @categoryId, @pending, @notes)`,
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
      const { merchant, categoryId } = categorize(db, rules, t);
      insert.run({
        accountId,
        externalId,
        date: t.date,
        name: t.name,
        merchant,
        amount: Math.round(t.amount * 100) / 100,
        categoryId,
        pending: t.pending ? 1 : 0,
        notes: t.notes ?? null,
      });
      added++;
    }
  })();
  return { added, duplicates };
}

export function snapshotBalances(db: Database.Database, date: string) {
  db.prepare(
    `INSERT INTO balance_snapshots (account_id, date, balance)
     SELECT id, ?, balance FROM accounts WHERE true
     ON CONFLICT(account_id, date) DO UPDATE SET balance = excluded.balance`,
  ).run(date);
}
