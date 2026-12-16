import { describe, expect, it } from "vitest";
import { categoryId, createDb } from "../db";
import { insertTransactions } from "../ingest";
import { seedDemo } from "../demo";

describe("ledger math", () => {
  it("friends' shares come out of your spending, paybacks are not income", () => {
    const db = createDb();
    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Card', 'Bank', 'credit') RETURNING id").get() as { id: number }).id;
    insertTransactions(db, acct, [
      { externalId: "a", date: "2026-11-01", name: "SUGARFISH", amount: -120, category: "Restaurants" },
      { externalId: "b", date: "2026-11-03", name: "Venmo from Alex", amount: 40, category: "Reimbursement" },
    ]);
    const exp = (db.prepare("SELECT id FROM transactions WHERE external_id = 'a'").get() as { id: number }).id;
    const pay = (db.prepare("SELECT id FROM transactions WHERE external_id = 'b'").get() as { id: number }).id;
    const alex = (db.prepare("INSERT INTO people (name) VALUES ('Alex') RETURNING id").get() as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 40) RETURNING id").get(exp, alex) as { id: number }).id;
    db.prepare("INSERT INTO reimbursement_matches (reimbursement_id, payment_txn_id, amount) VALUES (?, ?, 40)").run(claim, pay);

    const r = db
      .prepare(
        `SELECT SUM(CASE WHEN kind='expense' THEN -amount - owed END) AS spend,
                SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) AS income FROM txn_view`,
      )
      .get() as { spend: number; income: number };
    expect(r.spend).toBe(80);
    expect(r.income).toBe(0);
    expect((db.prepare("SELECT received FROM claim_view").get() as { received: number }).received).toBe(40);
  });

  it("re-importing the same CSV rows doesn't duplicate", () => {
    const db = createDb();
    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Chk', 'Bank', 'cash') RETURNING id").get() as { id: number }).id;
    const rows = [
      { date: "2026-11-01", name: "COFFEE", amount: -4.5 },
      { date: "2026-11-01", name: "COFFEE", amount: -4.5 },
    ];
    expect(insertTransactions(db, acct, rows)).toEqual({ added: 2, duplicates: 0 });
    expect(insertTransactions(db, acct, rows)).toEqual({ added: 0, duplicates: 2 });
  });

  it("applies user rules before built-in guesses", () => {
    const db = createDb();
    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Chk', 'Bank', 'cash') RETURNING id").get() as { id: number }).id;
    db.prepare("INSERT INTO rules (match_text, category_id, rename_to) VALUES ('amazon', ?, 'Amazon (books)')").run(categoryId(db, "Education"));
    insertTransactions(db, acct, [{ date: "2026-11-01", name: "AMAZON MKTPL*2K4", amount: -18 }]);
    const t = db.prepare("SELECT merchant, c.name AS cat FROM transactions t JOIN categories c ON c.id = t.category_id").get() as { merchant: string; cat: string };
    expect(t).toEqual({ merchant: "Amazon (books)", cat: "Education" });
  });

  it("demo data seeds and balances stay consistent", () => {
    const db = createDb();
    seedDemo(db, "2026-12-16");
    const checking = db.prepare("SELECT balance FROM accounts WHERE name = 'SoFi Checking'").get() as { balance: number };
    const snap = db.prepare("SELECT s.balance FROM balance_snapshots s JOIN accounts a ON a.id = s.account_id WHERE a.name = 'SoFi Checking' AND date = '2026-12-16'").get() as { balance: number };
    expect(snap.balance).toBeCloseTo(checking.balance, 2);
    expect((db.prepare("SELECT COUNT(*) AS n FROM reimbursements").get() as { n: number }).n).toBeGreaterThan(10);
  });
});
