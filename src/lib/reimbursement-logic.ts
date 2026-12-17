/**
 * Pure reimbursement logic (no database), so it can be unit tested.
 *
 * Vocabulary:
 *   expense      - something you paid for (a negative transaction)
 *   claim        - "Alex owes me $24 of that dinner" (a row in `reimbursements`)
 *   payment      - money coming in that pays a claim back (a positive transaction)
 *   match        - "this $24 Venmo pays back that claim"
 */

/** Who owes you, for an expense flagged "owed back" before you know who. A payment linked to it names them. */
export const SOMEONE = "Not sure yet";

export type ClaimStatus = "outstanding" | "partial" | "resolved" | "forgiven";

const EPS = 0.005;

export function claimStatus(amount: number, received: number, stored: "open" | "settled" | "forgiven"): ClaimStatus {
  if (stored === "forgiven") return "forgiven";
  if (stored === "settled") return "resolved";
  if (received >= amount - EPS) return "resolved";
  if (received > EPS) return "partial";
  return "outstanding";
}

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  outstanding: "Outstanding",
  partial: "Partially paid",
  resolved: "Resolved",
  forgiven: "Forgiven",
};

/** Splits a total evenly between people, putting leftover cents on the first shares. */
export function splitEvenly(total: number, ways: number): number[] {
  if (ways <= 0) return [];
  const cents = Math.round(Math.abs(total) * 100);
  const base = Math.floor(cents / ways);
  let rest = cents - base * ways;
  return Array.from({ length: ways }, () => {
    const c = base + (rest > 0 ? 1 : 0);
    rest -= 1;
    return c / 100;
  });
}

export interface OpenClaim {
  id: number;
  personName: string;
  aliases: string[];
  remaining: number;
  expenseDate: string;
  expenseLabel: string;
}

export interface CandidatePayment {
  id: number;
  date: string;
  remaining: number; // portion of this incoming payment not yet matched to anything
  text: string; // name + merchant + notes
}

export interface MatchSuggestion {
  claimId: number;
  paymentId: number;
  amount: number;
  score: number;
  reasons: string[];
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

function words(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9@ ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/** How strongly does this payment look like it pays back this claim? 0-100. */
export function scoreMatch(claim: OpenClaim, payment: CandidatePayment): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const gap = daysBetween(claim.expenseDate, payment.date);
  // People sometimes Venmo you before the card charge posts, but not weeks before.
  if (gap < -5) return { score: 0, reasons: ["payment is before the expense"] };
  if (payment.remaining < EPS) return { score: 0, reasons: [] };

  const text = payment.text.toLowerCase();
  const names = [claim.personName, ...claim.aliases].map((n) => n.trim().toLowerCase()).filter(Boolean);
  const nameTokens = names.flatMap((n) => [n, ...n.split(/\s+/).filter((t) => t.length >= 3)]);
  if (nameTokens.some((n) => text.includes(n))) {
    score += 50;
    reasons.push(`from ${claim.personName}`);
  }

  const amt = Math.min(claim.remaining, payment.remaining);
  if (Math.abs(payment.remaining - claim.remaining) < EPS) {
    score += 35;
    reasons.push("exact amount");
  } else if (Math.abs(payment.remaining - claim.remaining) / claim.remaining < 0.05) {
    score += 20;
    reasons.push("amount within 5%");
  } else if (payment.remaining > claim.remaining) {
    score += 5; // could be covering several things at once
  }

  if (gap <= 14) {
    score += 15;
    reasons.push(gap <= 0 ? "same time as expense" : `${gap}d after expense`);
  } else if (gap <= 45) {
    score += 8;
    reasons.push(`${gap}d after expense`);
  }

  // Venmo notes like "sushi 🍣" against "Sugarfish Sushi"
  const expenseWords = new Set(words(claim.expenseLabel));
  if (words(payment.text).some((w) => expenseWords.has(w))) {
    score += 10;
    reasons.push("note mentions the expense");
  }

  return { score: Math.min(score, 100), reasons: amt > 0 ? reasons : [] };
}

/**
 * Greedy best-first assignment: highest-scoring pairs win, and each claim/payment's
 * remaining balance is consumed so one $40 Venmo can't pay back three $40 dinners.
 */
export function suggestMatches(claims: OpenClaim[], payments: CandidatePayment[], minScore = 50): MatchSuggestion[] {
  const pairs: MatchSuggestion[] = [];
  for (const c of claims) {
    for (const p of payments) {
      const { score, reasons } = scoreMatch(c, p);
      if (score >= minScore) pairs.push({ claimId: c.id, paymentId: p.id, amount: 0, score, reasons });
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  const claimLeft = new Map(claims.map((c) => [c.id, c.remaining]));
  const payLeft = new Map(payments.map((p) => [p.id, p.remaining]));
  const out: MatchSuggestion[] = [];
  for (const pair of pairs) {
    const amount = Math.round(Math.min(claimLeft.get(pair.claimId)!, payLeft.get(pair.paymentId)!) * 100) / 100;
    if (amount < 0.01) continue;
    claimLeft.set(pair.claimId, claimLeft.get(pair.claimId)! - amount);
    payLeft.set(pair.paymentId, payLeft.get(pair.paymentId)! - amount);
    out.push({ ...pair, amount });
  }
  return out;
}

/**
 * While you drag a reimbursement over your purchases: does this purchase look like the one it pays back?
 * Same amount as what's left of the purchase, or an even share of it (you split a $90 dinner three ways),
 * bought no later than a few days after the money came in and no more than 4 months before.
 * Returns why, or null.
 */
export function likelyPaysBack(
  payback: { date: string; remaining: number },
  purchase: { date: string; amount: number; room: number },
): string | null {
  const gap = daysBetween(purchase.date, payback.date);
  if (gap < -5 || gap > 120 || purchase.room < 0.01) return null;
  if (Math.abs(purchase.room - payback.remaining) < 0.01) return "same amount";
  const spent = -purchase.amount;
  for (let k = 2; k <= 8; k++) {
    if (Math.abs(spent / k - payback.remaining) < 0.02 && payback.remaining <= purchase.room + 0.01) return `a 1/${k} share`;
  }
  return null;
}
