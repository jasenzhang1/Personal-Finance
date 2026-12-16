import type { Database } from "./sqlite";
import { categoryId as idOf } from "./db";

export interface RuleInput {
  match: string;
  /** Tag to give matching transactions. A hide rule without one uses "Transfer". */
  categoryId?: number;
  renameTo?: string;
  hide?: boolean;
  accountId?: number | null;
  direction?: "in" | "out" | null;
}

/**
 * Saves a rule and applies it to the transactions you already have.
 * Friend paybacks already linked to a split are left alone.
 */
export function createRule(db: Database, r: RuleInput): { id: number; applied: number } {
  const match = r.match.trim();
  if (!match) throw new Error("Enter text to match");
  const catId = r.categoryId ?? (r.hide ? idOf(db, "Transfer") : undefined);
  if (!catId) throw new Error("Pick a tag");
  const rename = r.renameTo?.trim() || null;
  const id = (
    db
      .prepare("INSERT INTO rules (match_text, category_id, rename_to, hide, account_id, direction) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
      .get(match, catId, rename, r.hide ? 1 : 0, r.accountId ?? null, r.direction ?? null) as { id: number }
  ).id;
  const where = ["(name LIKE @like OR merchant LIKE @like)", "id NOT IN (SELECT payment_txn_id FROM reimbursement_matches)"];
  if (r.accountId) where.push("account_id = @account");
  if (r.direction === "in") where.push("amount > 0");
  if (r.direction === "out") where.push("amount < 0");
  const applied = db
    .prepare(
      `UPDATE transactions SET category_id = @cat, merchant = COALESCE(@rename, merchant)${r.hide ? ", hidden = 1" : ""}
       WHERE ${where.join(" AND ")}`,
    )
    .run({ cat: catId, rename, like: `%${match}%`, ...(r.accountId ? { account: r.accountId } : {}) }).changes;
  return { id, applied };
}
