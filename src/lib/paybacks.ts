import type { Database } from "./sqlite";
import { categoryId } from "./db";

/**
 * Money that comes back for something you bought: a friend's Venmo/Zelle for their share,
 * a work reimbursement (Expensify), or a store refund on a card. It isn't income: it lowers
 * what the purchase really cost you, so it belongs with expenses.
 */
export function looksLikePayback(
  t: { name: string; merchant?: string | null; amount: number },
  account: { type: string; institution: string },
): boolean {
  if (t.amount <= 0) return false;
  const text = `${t.name} ${t.merchant ?? ""}`;
  if (/expensify|reimburse/i.test(text)) return true;
  if (/zelle (payment )?from/i.test(text)) return true;
  // Peer apps: money from a person. Cash-outs and top-ups are caught by hide rules first.
  if (/venmo|cash app/i.test(account.institution) && !/transfer|cash ?out|bank|^\s*venmo\s*$/i.test(text)) return true;
  // Money coming back onto a credit card that isn't you paying the bill is a refund.
  if (account.type === "credit" && !/payment|pmt|autopay|thank you|interest|cashback|cash back|reward/i.test(text)) return true;
  return false;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Who sent the money, for the "paid back by" label: a friend's name, an employer, or the store. */
export function payerName(t: { name: string; merchant?: string | null }): string {
  const n = t.name.trim();
  const zelle = n.match(/zelle (?:payment )?from\s+(.+?)(?:\s+for\b|\s+conf#|\s+on\s+\d|$)/i);
  if (zelle) return titleCase(zelle[1].trim());
  const paypal = n.match(/^payment from\s+(.+)$/i);
  if (paypal) return paypal[1].trim();
  const venmo = n.match(/^([^"“]+?)\s*["“]/);
  if (venmo) return venmo[1].trim();
  const des = n.match(/^(.+?)\s+DES:/);
  if (des) return titleCase(des[1].trim());
  return (t.merchant || n).trim();
}

export interface PurchaseCandidate {
  id: number;
  date: string;
  name: string;
  notes: string | null;
  category: string | null;
  icon: string | null;
  amount: number;
  /** How much of the purchase isn't already covered by someone else. */
  room: number;
  score: number;
  why: string;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !["the", "and", "for", "from", "payment", "zelle", "venmo", "des", "inc", "llc", "com", "www"].includes(w));

/** Rank purchases a payment most likely pays back. Pure, so it can be tested. */
export function rankPurchases(
  payment: { date: string; amount: number; name: string; merchant?: string | null; notes?: string | null },
  purchases: Omit<PurchaseCandidate, "score" | "why">[],
  payer: string,
): PurchaseCandidate[] {
  const payDay = Date.parse(payment.date);
  const payWords = new Set(words(`${payment.name} ${payment.merchant ?? ""}`));
  const noteWords = new Set(words(payment.notes ?? "").concat(words(payment.name.match(/["“](.+?)["”]/)?.[1] ?? "")));
  const payerWords = words(payer);
  return purchases
    .map((p) => {
      let score = 0;
      const why: string[] = [];
      const pw = words(`${p.name} ${p.notes ?? ""}`);
      if (Math.abs(p.room - payment.amount) < 0.01) {
        score += 4;
        why.push("same amount");
      } else {
        for (let k = 2; k <= 8; k++) {
          if (Math.abs(p.amount * -1 / k - payment.amount) < 0.02) {
            score += 3;
            why.push(`a 1/${k} share`);
            break;
          }
        }
      }
      if (pw.some((w) => payWords.has(w))) {
        score += 3;
        why.push("same place");
      }
      if (pw.some((w) => noteWords.has(w))) {
        score += 2;
        why.push("note matches");
      }
      if (payerWords.length && payerWords.some((w) => (p.notes ?? "").toLowerCase().includes(w))) {
        score += 2;
        why.push(`mentions ${payer}`);
      }
      const days = (payDay - Date.parse(p.date)) / 86_400_000;
      score -= Math.max(0, days) / 45;
      return { ...p, score: Math.round(score * 100) / 100, why: why.join(", ") };
    })
    .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
}

/** Purchases a payment could pay back: spending in the 4 months before it (or a search). */
export function purchaseCandidates(db: Database, paymentId: number, q?: string, limit = 12): PurchaseCandidate[] {
  const pay = db.prepare("SELECT id, date, amount, name, merchant, notes FROM transactions WHERE id = ?").get(paymentId) as
    | { id: number; date: string; amount: number; name: string; merchant: string | null; notes: string | null }
    | undefined;
  if (!pay) return [];
  const where = ["account_hidden = 0", "hidden = 0", "kind = 'expense'", "amount < 0", "-amount - owed > 0.005"];
  const args: (string | number)[] = [];
  if (q?.trim()) {
    const like = `%${q.trim()}%`;
    where.push("(name LIKE ? OR merchant LIKE ? OR notes LIKE ? OR printf('%.2f', -amount) LIKE ?)");
    args.push(like, like, like, `${q.trim().replace(/[$,]/g, "")}%`);
    where.push("date <= date(?, '+7 days')");
    args.push(pay.date);
  } else {
    where.push("date BETWEEN date(?, '-120 days') AND date(?, '+3 days')");
    args.push(pay.date, pay.date);
  }
  const rows = db
    .prepare(
      `SELECT id, date, COALESCE(merchant, name) AS name, notes, category, icon, amount,
              ROUND(-amount - owed, 2) AS room
       FROM txn_view WHERE ${where.join(" AND ")} ORDER BY date DESC LIMIT 400`,
    )
    .all(...args) as Omit<PurchaseCandidate, "score" | "why">[];
  return rankPurchases(pay, rows, payerName(pay)).slice(0, limit);
}

function personId(db: Database, name: string) {
  const clean = name.trim();
  if (!clean) throw new Error("Enter who paid you back");
  const existing = db.prepare("SELECT id FROM people WHERE lower(name) = lower(?)").get(clean) as { id: number } | undefined;
  if (existing) return existing.id;
  return (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(clean) as { id: number }).id;
}

/**
 * Say a payment pays back (part of) a purchase. Records who covered that part of the purchase,
 * attaches the payment to it, and tags the payment "Reimbursement" so it isn't counted as income.
 * Returns the amount linked.
 */
export function linkPayback(db: Database, paymentId: number, purchaseId: number, payer: string, amount?: number): number {
  return db.transaction(() => {
    const pay = db
      .prepare(
        `SELECT amount, COALESCE((SELECT SUM(amount) FROM reimbursement_matches WHERE payment_txn_id = t.id), 0) AS used
         FROM transactions t WHERE id = ?`,
      )
      .get(paymentId) as { amount: number; used: number } | undefined;
    const buy = db.prepare("SELECT amount, owed FROM txn_view WHERE id = ?").get(purchaseId) as { amount: number; owed: number } | undefined;
    if (!pay || !buy) throw new Error("Transaction not found");
    if (pay.amount <= 0) throw new Error("A payback has to be money coming in.");
    if (buy.amount >= 0) throw new Error("Pick a purchase (money you spent).");
    const max = Math.min(pay.amount - pay.used, -buy.amount - buy.owed);
    const amt = Math.round(Math.min(amount && amount > 0 ? amount : max, max) * 100) / 100;
    if (amt < 0.01) throw new Error("Nothing left to link: the payment is used up or the purchase is already fully covered.");
    const claim = db
      .prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount, status, auto, closed_at) VALUES (?, ?, ?, 'open', 1, NULL) RETURNING id")
      .get(purchaseId, personId(db, payer), amt) as { id: number };
    db.prepare("INSERT INTO reimbursement_matches (reimbursement_id, payment_txn_id, amount) VALUES (?, ?, ?)").run(claim.id, paymentId, amt);
    db.prepare("UPDATE transactions SET category_id = ?, reviewed = 1 WHERE id = ?").run(categoryId(db, "Reimbursement"), paymentId);
    return amt;
  })();
}

/** Undo a link. A claim that only existed because of the link goes too. */
export function unlinkPayback(db: Database, claimId: number, paymentId: number) {
  db.transaction(() => {
    db.prepare("DELETE FROM reimbursement_matches WHERE reimbursement_id = ? AND payment_txn_id = ?").run(claimId, paymentId);
    db.prepare(
      "DELETE FROM reimbursements WHERE id = ? AND auto = 1 AND NOT EXISTS (SELECT 1 FROM reimbursement_matches WHERE reimbursement_id = ?)",
    ).run(claimId, claimId);
  })();
}
