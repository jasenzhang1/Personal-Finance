"use server";

import { revalidatePath } from "next/cache";
import { categoryId, getDb } from "@/lib/db";
import { parseStatement } from "@/lib/csv";
import { applyAmazonOrders, parseAmazonOrders, type AmazonImportResult } from "@/lib/amazon";
import { insertTransactions, snapshotBalances } from "@/lib/ingest";
import { clearDemo, seedDemo } from "@/lib/demo";
import { today } from "@/lib/format";
import { matchSuggestions } from "@/lib/queries";
import * as plaid from "@/lib/plaid";
import { createTag, deleteTag, updateTag, type TagInput } from "@/lib/tags";
import { createRule } from "@/lib/rules";
import { isTagColor } from "@/lib/tagColors";
import { closeClaim, linkPayback, nameClaimPayer, payerName, purchaseCandidates, reopenClaim, SOMEONE, unlinkPayback } from "@/lib/paybacks";
import { checkStatement, type StatementCheck } from "@/lib/audit";

type Result = { ok: true; message?: string } | { ok: false; error: string };

const done = (message?: string): Result => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};
const fail = (e: unknown): Result => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

/* ---------------------------------------------------------------- transactions */

export async function setCategory(txnId: number, catId: number, opts: { applyToMerchant?: boolean } = {}): Promise<Result> {
  const db = getDb();
  db.prepare("UPDATE transactions SET category_id = ?, reviewed = 1 WHERE id = ?").run(catId, txnId);
  if (opts.applyToMerchant) {
    const t = db.prepare("SELECT COALESCE(merchant, name) AS m FROM transactions WHERE id = ?").get(txnId) as { m: string };
    db.prepare("DELETE FROM rules WHERE lower(match_text) = lower(?)").run(t.m);
    db.prepare("INSERT INTO rules (match_text, category_id) VALUES (?, ?)").run(t.m, catId);
    const n = db.prepare("UPDATE transactions SET category_id = ? WHERE COALESCE(merchant, name) = ? AND id NOT IN (SELECT payment_txn_id FROM reimbursement_matches)").run(catId, t.m).changes;
    return done(`Rule saved. Updated ${n} transaction${n === 1 ? "" : "s"} from ${t.m}.`);
  }
  return done();
}

/* ---------------------------------------------------------------- tags */

/** Creates an expense or revenue tag, and optionally puts a transaction under it right away. */
export async function addTag(tag: TagInput, txnId?: number): Promise<Result & { id?: number }> {
  try {
    const db = getDb();
    const id = createTag(db, tag);
    if (txnId) db.prepare("UPDATE transactions SET category_id = ?, reviewed = 1 WHERE id = ?").run(id, txnId);
    return { ...done(`Added tag "${tag.name.trim()}".`), id };
  } catch (e) {
    return fail(e);
  }
}

export async function editTag(id: number, patch: { name?: string; group?: string; icon?: string }): Promise<Result> {
  try {
    updateTag(getDb(), id, patch);
    return done("Saved.");
  } catch (e) {
    return fail(e);
  }
}

export async function setGroupColor(group: string, color: string): Promise<Result> {
  if (!isTagColor(color)) return fail("Unknown color");
  getDb()
    .prepare("INSERT INTO group_colors (name, color) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET color = excluded.color")
    .run(group.trim(), color);
  return done();
}

export async function removeTag(id: number): Promise<Result> {
  try {
    const { moved, to } = deleteTag(getDb(), id);
    return done(moved ? `Deleted. ${moved} transaction${moved === 1 ? "" : "s"} moved to ${to}.` : "Deleted.");
  } catch (e) {
    return fail(e);
  }
}

/** Hide a transaction from every table and total (or bring it back). */
export async function setHidden(txnId: number, hidden: boolean): Promise<Result> {
  getDb().prepare("UPDATE transactions SET hidden = ?, reviewed = 1 WHERE id = ?").run(hidden ? 1 : 0, txnId);
  return done(hidden ? "Hidden. Find it again under the Hidden tab." : "Back in your tables and totals.");
}

export async function setNotes(txnId: number, notes: string): Promise<Result> {
  getDb().prepare("UPDATE transactions SET notes = ? WHERE id = ?").run(notes.trim() || null, txnId);
  return done();
}

export async function setMerchant(txnId: number, merchant: string): Promise<Result> {
  getDb().prepare("UPDATE transactions SET merchant = ? WHERE id = ?").run(merchant.trim() || null, txnId);
  return done();
}

/* ---------------------------------------------------------------- reimbursements */

function personId(name: string) {
  const db = getDb();
  const clean = name.trim();
  if (!clean) throw new Error("Enter a name");
  const existing = db.prepare("SELECT id FROM people WHERE lower(name) = lower(?)").get(clean) as { id: number } | undefined;
  if (existing) return existing.id;
  return (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(clean) as { id: number }).id;
}

/** "I paid for this; these people owe me these amounts." Replaces any open claims on the transaction. */
export async function splitTransaction(txnId: number, shares: { person: string; amount: number }[], note: string): Promise<Result> {
  try {
    const db = getDb();
    const t = db.prepare("SELECT amount FROM transactions WHERE id = ?").get(txnId) as { amount: number } | undefined;
    if (!t) throw new Error("Transaction not found");
    if (t.amount >= 0) throw new Error("Only money you spent can be split.");
    const valid = shares.filter((s) => s.person.trim() && s.amount > 0);
    // Claims with payments attached, or already settled/forgiven, are kept as they are.
    const locked = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS v FROM reimbursements WHERE expense_txn_id = ?
           AND (status != 'open' OR id IN (SELECT reimbursement_id FROM reimbursement_matches))`,
        )
        .get(txnId) as { v: number }
    ).v;
    const total = valid.reduce((s, x) => s + x.amount, 0) + locked;
    if (total > -t.amount + 0.005) throw new Error(`Friends can't owe more than the ${-t.amount} total.`);
    db.transaction(() => {
      db.prepare(
        `DELETE FROM reimbursements WHERE expense_txn_id = ? AND status = 'open'
         AND id NOT IN (SELECT reimbursement_id FROM reimbursement_matches)`,
      ).run(txnId);
      const ins = db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount, note) VALUES (?, ?, ?, ?)");
      for (const s of valid) ins.run(txnId, personId(s.person), Math.round(s.amount * 100) / 100, note.trim() || null);
    })();
    return done(valid.length ? `Tracking ${valid.length} reimbursement${valid.length > 1 ? "s" : ""}.` : "Split removed.");
  } catch (e) {
    return fail(e);
  }
}

/**
 * "Someone owes me for this and hasn't paid yet." Flags (part of) a purchase as owed back so it waits on
 * the Reimbursements page to be matched with the payment that settles it. Who is optional.
 */
export async function flagOwed(txnId: number, person: string, amount?: number): Promise<Result> {
  try {
    const db = getDb();
    const t = db.prepare("SELECT amount, owed FROM txn_view WHERE id = ?").get(txnId) as { amount: number; owed: number } | undefined;
    if (!t) throw new Error("Transaction not found");
    if (t.amount >= 0) throw new Error("Only money you spent can be owed back.");
    const left = Math.round((-t.amount - t.owed) * 100) / 100;
    if (left < 0.01) throw new Error("All of this is already owed back.");
    const amt = Math.round(Math.min(amount && amount > 0 ? amount : left, left) * 100) / 100;
    const who = person.trim() || SOMEONE;
    db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, ?)").run(txnId, personId(who), amt);
    return done(`Waiting on ${amt.toFixed(2)}${person.trim() ? ` from ${who}` : ""}. Match it with the payback under Reimbursements.`);
  } catch (e) {
    return fail(e);
  }
}

export async function setClaimStatus(claimId: number, status: "open" | "settled" | "forgiven"): Promise<Result> {
  if (status === "open") {
    reopenClaim(getDb(), claimId);
    return done();
  }
  getDb()
    .prepare("UPDATE reimbursements SET status = ?, closed_at = CASE WHEN ? = 'open' THEN NULL ELSE datetime('now') END WHERE id = ?")
    .run(status, status, claimId);
  return done();
}

/** Done linking paybacks to this: whatever wasn't paid back is your own share. */
export async function closeReimbursement(claimId: number): Promise<Result> {
  try {
    const { received, kept } = closeClaim(getDb(), claimId);
    return done(received < 0.01 ? "Closed: all of it is your share." : `Closed: ${received.toFixed(2)} paid back${kept >= 0.01 ? `, ${kept.toFixed(2)} is your share` : ""}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteClaim(claimId: number): Promise<Result> {
  const db = getDb();
  db.prepare("DELETE FROM reimbursements WHERE id = ?").run(claimId);
  return done();
}

function applyMatch(claimId: number, paymentTxnId: number, amount: number) {
  const db = getDb();
  const claim = db.prepare("SELECT amount, received FROM claim_view WHERE id = ?").get(claimId) as { amount: number; received: number } | undefined;
  const pay = db
    .prepare("SELECT amount, COALESCE((SELECT SUM(amount) FROM reimbursement_matches WHERE payment_txn_id = t.id), 0) AS used FROM transactions t WHERE id = ?")
    .get(paymentTxnId) as { amount: number; used: number } | undefined;
  if (!claim || !pay) throw new Error("Not found");
  const payer = db.prepare("SELECT name, merchant FROM transactions WHERE id = ?").get(paymentTxnId) as { name: string; merchant: string | null };
  if (pay.amount <= 0) throw new Error("A reimbursement has to be money coming in.");
  const max = Math.min(claim.amount - claim.received, pay.amount - pay.used);
  const amt = Math.round(Math.min(amount || max, max) * 100) / 100;
  if (amt < 0.01) throw new Error("Nothing left to match: the claim is paid or the payment is used up.");
  db.prepare(
    `INSERT INTO reimbursement_matches (reimbursement_id, payment_txn_id, amount) VALUES (?, ?, ?)
     ON CONFLICT(reimbursement_id, payment_txn_id) DO UPDATE SET amount = amount + excluded.amount`,
  ).run(claimId, paymentTxnId, amt);
  nameClaimPayer(db, claimId, payerName(payer));
  // Paybacks aren't income: re-categorize so they don't inflate "money in".
  db.prepare("UPDATE transactions SET category_id = ?, reviewed = 1 WHERE id = ?").run(categoryId(db, "Reimbursement"), paymentTxnId);
}

export async function matchPayment(claimId: number, paymentTxnId: number, amount?: number): Promise<Result> {
  try {
    getDb().transaction(() => applyMatch(claimId, paymentTxnId, amount ?? 0))();
    return done("Matched.");
  } catch (e) {
    return fail(e);
  }
}

export async function unmatchPayment(claimId: number, paymentTxnId: number): Promise<Result> {
  // The payment stays a "Reimbursement" (a payback not linked to a purchase yet), not income.
  unlinkPayback(getDb(), claimId, paymentTxnId);
  return done();
}

/** Purchases a payment might pay back, best guesses first (or matching a search). */
export async function findPurchases(paymentTxnId: number, q?: string) {
  return { payer: payerFor(paymentTxnId), candidates: purchaseCandidates(getDb(), paymentTxnId, q) };
}

function payerFor(id: number) {
  const t = getDb().prepare("SELECT name, merchant FROM transactions WHERE id = ?").get(id) as { name: string; merchant: string | null } | undefined;
  return t ? payerName(t) : "";
}

/** "This payment pays back that purchase." */
export async function linkPaymentToPurchase(paymentTxnId: number, purchaseTxnId: number, payer: string, amount?: number): Promise<Result> {
  try {
    const amt = linkPayback(getDb(), paymentTxnId, purchaseTxnId, payer, amount);
    return done(`Linked ${amt.toFixed(2)}.`);
  } catch (e) {
    return fail(e);
  }
}

/** A reimbursement dropped onto a purchase: whoever sent the money is who paid that part back. */
export async function dropPaybackOnPurchase(paymentTxnId: number, purchaseTxnId: number): Promise<Result> {
  try {
    const payer = payerFor(paymentTxnId);
    const amt = linkPayback(getDb(), paymentTxnId, purchaseTxnId, payer);
    return done(`Linked ${amt.toFixed(2)}${payer ? ` from ${payer}` : ""}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function acceptSuggestions(pairs: { claimId: number; paymentId: number; amount: number }[]): Promise<Result> {
  try {
    getDb().transaction(() => pairs.forEach((p) => applyMatch(p.claimId, p.paymentId, p.amount)))();
    return done(`Matched ${pairs.length} payment${pairs.length === 1 ? "" : "s"}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function autoMatchAll(minScore = 85): Promise<Result> {
  const s = (await matchSuggestions()).filter((x) => x.score >= minScore);
  if (!s.length) return { ok: true, message: "No confident matches right now." };
  return acceptSuggestions(s.map((x) => ({ claimId: x.claimId, paymentId: x.paymentId, amount: x.amount })));
}

export async function savePerson(id: number | null, name: string, aliases: string): Promise<Result> {
  try {
    const db = getDb();
    if (id) db.prepare("UPDATE people SET name = ?, aliases = ? WHERE id = ?").run(name.trim(), aliases.trim(), id);
    else db.prepare("INSERT INTO people (name, aliases) VALUES (?, ?)").run(name.trim(), aliases.trim());
    return done();
  } catch (e) {
    return fail(e);
  }
}

/* ---------------------------------------------------------------- budgets & rules */

export async function setBudget(catId: number, amount: number | null): Promise<Result> {
  const db = getDb();
  if (amount == null || Number.isNaN(amount)) db.prepare("DELETE FROM budgets WHERE category_id = ?").run(catId);
  else db.prepare("INSERT INTO budgets (category_id, amount) VALUES (?, ?) ON CONFLICT(category_id) DO UPDATE SET amount = excluded.amount").run(catId, Math.max(0, amount));
  return done();
}

export async function addRule(
  matchText: string,
  catId: number | undefined,
  renameTo: string,
  opts: { hide?: boolean; accountId?: number | null; direction?: "in" | "out" | null } = {},
): Promise<Result> {
  try {
    const { applied } = createRule(getDb(), { match: matchText, categoryId: catId, renameTo, ...opts });
    const verb = opts.hide ? "hid" : "applied to";
    return done(`Rule added and ${verb} ${applied} existing transaction${applied === 1 ? "" : "s"}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRule(id: number): Promise<Result> {
  getDb().prepare("DELETE FROM rules WHERE id = ?").run(id);
  return done();
}

/* ---------------------------------------------------------------- accounts */

export async function importCsv(form: FormData): Promise<Result> {
  try {
    const db = getDb();
    const file = form.get("file") as File | null;
    if (!file || !file.size) throw new Error("Choose a CSV file");
    if (file.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB");
    const parsed = parseStatement(await file.text(), { flipSign: form.get("flip") === "on" });
    let accountId = Number(form.get("accountId"));
    if (!accountId) {
      const name = String(form.get("newName") || "").trim() || (parsed.format === "venmo" ? "Venmo" : parsed.format === "paypal" ? "PayPal" : "Imported account");
      const type = String(form.get("newType") || (parsed.format === "generic" ? "cash" : "wallet"));
      const inst = String(form.get("institution") || "").trim() || name;
      accountId = (db.prepare("INSERT INTO accounts (name, institution, type, source) VALUES (?, ?, ?, 'csv') RETURNING id").get(name, inst, type) as { id: number }).id;
    }
    const { added, duplicates } = insertTransactions(
      db,
      accountId,
      parsed.rows.map((r) => ({
        externalId: r.externalId,
        date: r.date,
        name: r.name,
        merchant: r.counterparty,
        amount: r.amount,
        notes: r.notes,
        details: r.raw ? JSON.stringify({ statement: r.raw }) : undefined,
      })),
    );
    const bal = form.get("balance");
    if (bal !== null && String(bal).trim() !== "") {
      db.prepare("UPDATE accounts SET balance = ?, updated_at = datetime('now') WHERE id = ?").run(Number(bal), accountId);
    }
    snapshotBalances(db, today());
    const fmt = parsed.format === "generic" ? "CSV" : parsed.format === "venmo" ? "Venmo statement" : "PayPal statement";
    return done(`${fmt}: imported ${added} transaction${added === 1 ? "" : "s"}${duplicates ? `, skipped ${duplicates} already imported` : ""}${parsed.skipped ? `, ignored ${parsed.skipped} incomplete rows` : ""}.`);
  } catch (e) {
    return fail(e);
  }
}

/** Amazon "Your Orders" export: fill in what each Amazon charge was for. Adds no transactions. */
export async function importAmazonOrders(form: FormData): Promise<({ ok: true } & AmazonImportResult) | { ok: false; error: string }> {
  try {
    const file = form.get("file") as File | null;
    if (!file || !file.size) throw new Error("Choose your Amazon order history file (CSV)");
    if (file.size > 25 * 1024 * 1024) throw new Error("File is larger than 25 MB");
    const { items } = parseAmazonOrders(await file.text());
    if (!items.length) throw new Error("No orders found in that file");
    const r = applyAmazonOrders(getDb(), items);
    revalidatePath("/", "layout");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function createManualAccount(name: string, institution: string, type: string, balance: number): Promise<Result> {
  const db = getDb();
  db.prepare("INSERT INTO accounts (name, institution, type, balance, source) VALUES (?, ?, ?, ?, 'manual')").run(name.trim(), institution.trim() || name.trim(), type, balance);
  snapshotBalances(db, today());
  return done();
}

export async function updateAccount(id: number, patch: { name?: string; balance?: number; hidden?: boolean }): Promise<Result> {
  const db = getDb();
  if (patch.name !== undefined) db.prepare("UPDATE accounts SET name = ? WHERE id = ?").run(patch.name, id);
  if (patch.balance !== undefined) {
    db.prepare("UPDATE accounts SET balance = ?, updated_at = datetime('now') WHERE id = ? AND source != 'plaid'").run(patch.balance, id);
    snapshotBalances(db, today());
  }
  if (patch.hidden !== undefined) db.prepare("UPDATE accounts SET hidden = ? WHERE id = ?").run(patch.hidden ? 1 : 0, id);
  return done();
}

export async function deleteAccount(id: number): Promise<Result> {
  try {
    const db = getDb();
    const a = db.prepare("SELECT plaid_item_id FROM accounts WHERE id = ?").get(id) as { plaid_item_id: number | null } | undefined;
    if (a?.plaid_item_id) {
      const siblings = (db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE plaid_item_id = ?").get(a.plaid_item_id) as { n: number }).n;
      if (siblings <= 1) {
        await plaid.removeItem(a.plaid_item_id);
        return done();
      }
    }
    db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function loadDemoData(): Promise<Result> {
  seedDemo(getDb(), today());
  return done("Demo data loaded.");
}

export async function removeDemoData(): Promise<Result> {
  clearDemo(getDb());
  return done("Demo data removed.");
}

/* ---------------------------------------------------------------- Plaid */

export async function plaidLinkToken(updateItemId?: number): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  try {
    return { ok: true, token: await plaid.createLinkToken(updateItemId) };
  } catch (e) {
    return fail(e) as { ok: false; error: string };
  }
}

export async function plaidExchange(publicToken: string): Promise<Result> {
  try {
    await plaid.exchangePublicToken(publicToken);
    return done("Account linked and synced.");
  } catch (e) {
    return fail(e);
  }
}

/** Re-read history from linked banks to fill in "What the bank says" on older transactions. */
export async function refreshBankDetails(): Promise<Result> {
  try {
    const r = await plaid.backfillDetails();
    if (r.errors.length) return { ok: false, error: r.errors.join("; ") };
    return done(`Updated details for ${r.updated} transactions.`);
  } catch (e) {
    return fail(e);
  }
}

export async function syncNow(): Promise<Result> {
  try {
    const r = await plaid.syncAll();
    if (r.errors.length) return { ok: false, error: r.errors.join("; ") };
    return done(r.items ? `Synced ${r.items} connection${r.items === 1 ? "" : "s"}.` : "Nothing to sync yet.");
  } catch (e) {
    return fail(e);
  }
}

/** Starts budgets at the 3-month average of your share, rounded up to $5. */
export async function budgetsFromAverage(): Promise<Result> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT category_id, SUM(-amount - owed) / 3.0 AS avg FROM txn_view
       WHERE kind = 'expense' AND account_hidden = 0 AND hidden = 0
         AND date >= date('now', 'start of month', '-3 months') AND date < date('now', 'start of month')
       GROUP BY category_id HAVING avg > 5`,
    )
    .all() as { category_id: number; avg: number }[];
  const up = db.prepare("INSERT INTO budgets (category_id, amount) VALUES (?, ?) ON CONFLICT(category_id) DO UPDATE SET amount = excluded.amount");
  db.transaction(() => rows.forEach((r) => up.run(r.category_id, Math.ceil(r.avg / 5) * 5)))();
  return done(`Set ${rows.length} budgets from your last 3 months.`);
}

/* ---------------------------------------------------------------- checking */

/** Compare a downloaded statement with what the app has for that account. Changes nothing. */
export async function checkStatementFile(form: FormData): Promise<({ ok: true } & StatementCheck) | { ok: false; error: string }> {
  try {
    const file = form.get("file") as File | null;
    if (!file || !file.size) throw new Error("Choose a statement file (CSV)");
    if (file.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB");
    const accountId = Number(form.get("accountId"));
    if (!accountId) throw new Error("Pick the account this statement is for");
    const parsed = parseStatement(await file.text(), { flipSign: form.get("flip") === "on" });
    if (!parsed.rows.length) throw new Error("No transactions found in that file");
    return { ok: true, ...checkStatement(getDb(), accountId, parsed.rows.map((r) => ({ date: r.date, name: r.name, amount: r.amount }))) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Everything stored about one transaction from the bank, for the drawer's "What the bank says". */
export async function getBankDetails(txnId: number): Promise<{ name: string; source: string; details: Record<string, unknown> | null }> {
  const t = getDb()
    .prepare("SELECT t.name, t.details, a.source FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?")
    .get(txnId) as { name: string; details: string | null; source: string } | undefined;
  if (!t) return { name: "", source: "", details: null };
  let details: Record<string, unknown> | null = null;
  try {
    details = t.details ? (JSON.parse(t.details) as Record<string, unknown>) : null;
  } catch {
    details = null;
  }
  return { name: t.name, source: t.source, details };
}
