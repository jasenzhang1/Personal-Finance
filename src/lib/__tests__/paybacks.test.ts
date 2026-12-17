import { describe, expect, it } from "vitest";
import { createDb } from "../db";
import { insertTransactions } from "../ingest";
import { closeClaim, linkPayback, looksLikePayback, nameClaimPayer, payerName, purchaseCandidates, rankPurchases, reopenClaim, SOMEONE, unlinkPayback } from "../paybacks";

function setup() {
  const db = createDb();
  const acct = (name: string, institution: string, type: string) =>
    (db.prepare("INSERT INTO accounts (name, institution, type) VALUES (?, ?, ?) RETURNING id").get(name, institution, type) as { id: number }).id;
  return { db, checking: acct("Checking", "Bank", "cash"), card: acct("Card", "Bank", "credit"), venmo: acct("Personal", "Venmo", "wallet") };
}
const txn = (db: ReturnType<typeof createDb>, ext: string) =>
  db.prepare("SELECT t.id, c.name AS tag, c.kind, v.owed, v.matched_in FROM transactions t JOIN categories c ON c.id = t.category_id JOIN txn_view v ON v.id = t.id WHERE external_id = ?").get(ext) as {
    id: number;
    tag: string;
    kind: string;
    owed: number;
    matched_in: number;
  };

describe("spotting paybacks", () => {
  const bank = { type: "cash", institution: "Bank" };
  it("treats friends, work reimbursements and card refunds as paybacks, not income", () => {
    expect(looksLikePayback({ name: 'Zelle payment from SAM RIVERA for "Parking"', amount: 40 }, bank)).toBe(true);
    expect(looksLikePayback({ name: "Acme Corp DES:Expensify ID:R1", amount: 18.5 }, bank)).toBe(true);
    expect(looksLikePayback({ name: 'Jo Park "Uber"', amount: 8 }, { type: "wallet", institution: "Venmo" })).toBe(true);
    expect(looksLikePayback({ name: "HARBOR OUTFITTERS", amount: 49 }, { type: "credit", institution: "Bank" })).toBe(true);
  });
  it("leaves paychecks, card payments and money going out alone", () => {
    expect(looksLikePayback({ name: "ACME CORP DES:PAYROLL", amount: 2400 }, bank)).toBe(false);
    expect(looksLikePayback({ name: "PAYMENT - THANK YOU", amount: 500 }, { type: "credit", institution: "Bank" })).toBe(false);
    expect(looksLikePayback({ name: 'Zelle payment from SAM RIVERA', amount: -40 }, bank)).toBe(false);
  });
  it("names who paid", () => {
    expect(payerName({ name: 'Zelle payment from SAM RIVERA for "Parking"; Conf# x1' })).toBe("Sam Rivera");
    expect(payerName({ name: "Zelle payment from JO PARK Conf# abc" })).toBe("Jo Park");
    expect(payerName({ name: 'Jo Park "Uber"' })).toBe("Jo Park");
    expect(payerName({ name: "Payment from Lee Chen" })).toBe("Lee Chen");
    expect(payerName({ name: "ACME CORP DES:Expensify ID:R1" })).toBe("Acme Corp");
    expect(payerName({ name: "HARBOR OUTFITTERS 123", merchant: "Harbor Outfitters" })).toBe("Harbor Outfitters");
  });
});

describe("importing paybacks", () => {
  it("files a friend's Zelle and a card refund under Reimbursement, but a paycheck under income", () => {
    const { db, checking, card } = setup();
    insertTransactions(db, checking, [
      { externalId: "z", date: "2026-03-02", name: 'Zelle payment from SAM RIVERA for "Dinner"', amount: 30, category: "Other Income" },
      { externalId: "p", date: "2026-03-01", name: "ACME CORP DES:PAYROLL", amount: 2400, category: "Paycheck" },
    ]);
    insertTransactions(db, card, [{ externalId: "r", date: "2026-03-03", name: "HARBOR OUTFITTERS", amount: 49 }]);
    expect(txn(db, "z").kind).toBe("reimbursement");
    expect(txn(db, "r").kind).toBe("reimbursement");
    expect(txn(db, "p").kind).toBe("income");
  });
});

describe("linking a payback to its purchase", () => {
  it("lowers what the purchase cost you, and unlinking puts it back", () => {
    const { db, card, venmo } = setup();
    insertTransactions(db, card, [{ externalId: "dinner", date: "2026-04-10", name: "HARBOR GRILL", amount: -90 }]);
    insertTransactions(db, venmo, [{ externalId: "back", date: "2026-04-11", name: 'Jo Park "Harbor grill"', amount: 30 }]);
    const dinner = txn(db, "dinner").id;
    const back = txn(db, "back").id;

    const best = purchaseCandidates(db, back)[0];
    expect(best.id).toBe(dinner);

    expect(linkPayback(db, back, dinner, "Jo Park")).toBe(30);
    expect(txn(db, "dinner").owed).toBe(30);
    expect(txn(db, "back").matched_in).toBe(30);
    expect(txn(db, "back").tag).toBe("Reimbursement");
    expect(() => linkPayback(db, back, dinner, "Jo Park")).toThrow(/Nothing left/);

    const claim = (db.prepare("SELECT id FROM reimbursements").get() as { id: number }).id;
    unlinkPayback(db, claim, back);
    expect(txn(db, "dinner").owed).toBe(0);
    expect(txn(db, "back").kind).toBe("reimbursement"); // still a payback, just not linked
    expect(db.prepare("SELECT COUNT(*) AS n FROM reimbursements").get()).toEqual({ n: 0 });
  });

  it("fills a purchase flagged as owed back, and names whoever paid it", () => {
    const { db, card, venmo } = setup();
    insertTransactions(db, card, [{ externalId: "tickets", date: "2026-04-10", name: "CITY THEATER", amount: -60 }]);
    insertTransactions(db, venmo, [{ externalId: "pay", date: "2026-04-12", name: 'Sam Rivera "tickets"', amount: 60 }]);
    const tickets = txn(db, "tickets").id;
    const pay = txn(db, "pay").id;
    // Flagged "owed back" before knowing who: the whole purchase is waiting.
    const someone = (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(SOMEONE) as { id: number }).id;
    db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 60)").run(tickets, someone);
    expect(txn(db, "tickets").owed).toBe(60);

    // Still offered as a match, and linking fills the flag instead of refusing.
    expect(purchaseCandidates(db, pay).map((c) => c.id)).toContain(tickets);
    expect(linkPayback(db, pay, tickets, "Sam Rivera")).toBe(60);
    const claims = db.prepare("SELECT p.name, r.amount FROM reimbursements r JOIN people p ON p.id = r.person_id").all();
    expect(claims).toEqual([{ name: "Sam Rivera", amount: 60 }]);
    expect(txn(db, "pay").matched_in).toBe(60);
  });

  it("only renames claims nobody was named on", () => {
    const { db, card } = setup();
    insertTransactions(db, card, [{ externalId: "x", date: "2026-04-10", name: "SHOP", amount: -20 }]);
    const jo = (db.prepare("INSERT INTO people (name) VALUES ('Jo Park') RETURNING id").get() as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 20) RETURNING id").get(txn(db, "x").id, jo) as { id: number }).id;
    nameClaimPayer(db, claim, "Sam Rivera");
    expect(db.prepare("SELECT person_id FROM reimbursements WHERE id = ?").get(claim)).toEqual({ person_id: jo });
  });

  it("ranks an exact refund and an even share above unrelated purchases", () => {
    const base = { notes: null, category: "Food", icon: null };
    const ranked = rankPurchases(
      { date: "2026-05-20", amount: 25, name: "Zelle payment from JO PARK", notes: null },
      [
        { ...base, id: 1, date: "2026-05-19", name: "Corner Deli", amount: -12, room: 12 },
        { ...base, id: 2, date: "2026-05-01", name: "Harbor Grill", amount: -100, room: 100 },
        { ...base, id: 3, date: "2026-04-01", name: "Pottery Shop", amount: -25, room: 25 },
      ],
      "Jo Park",
    );
    expect(ranked.map((r) => r.id).slice(0, 2)).toEqual([3, 2]);
  });
});

describe("closing a reimbursement and keeping the rest as your share", () => {
  function dinner() {
    const { db, card, venmo } = setup();
    insertTransactions(db, card, [{ externalId: "dinner", date: "2026-05-01", name: "HARBOR GRILL", amount: -200 }]);
    insertTransactions(db, venmo, [
      { externalId: "a", date: "2026-05-02", name: 'Jo Park "dinner"', amount: 80 },
      { externalId: "b", date: "2026-05-03", name: 'Sam Rivera "dinner"', amount: 80 },
    ]);
    const someone = (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(SOMEONE) as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 200) RETURNING id").get(txn(db, "dinner").id, someone) as { id: number }).id;
    linkPayback(db, txn(db, "a").id, txn(db, "dinner").id, "Jo Park");
    linkPayback(db, txn(db, "b").id, txn(db, "dinner").id, "Sam Rivera");
    return { db, claim };
  }
  const row = (db: ReturnType<typeof createDb>, id: number) =>
    db.prepare("SELECT amount, full_amount, status FROM reimbursements WHERE id = ?").get(id);

  it("shrinks what's owed to what came back, so the rest counts as your spending", () => {
    const { db, claim } = dinner();
    expect(txn(db, "dinner").owed).toBe(200);
    expect(closeClaim(db, claim)).toEqual({ received: 160, kept: 40 });
    expect(row(db, claim)).toEqual({ amount: 160, full_amount: 200, status: "settled" });
    expect(txn(db, "dinner").owed).toBe(160);
  });

  it("reopens with the original amount, by hand or when a payment is unlinked", () => {
    const { db, claim } = dinner();
    closeClaim(db, claim);
    reopenClaim(db, claim);
    expect(row(db, claim)).toEqual({ amount: 200, full_amount: null, status: "open" });

    closeClaim(db, claim);
    unlinkPayback(db, claim, txn(db, "b").id);
    expect(row(db, claim)).toEqual({ amount: 200, full_amount: null, status: "open" });
    expect(txn(db, "dinner").owed).toBe(200);
  });

  it("forgives a claim nothing came back for", () => {
    const { db, card } = setup();
    insertTransactions(db, card, [{ externalId: "x", date: "2026-05-01", name: "SHOP", amount: -50 }]);
    const jo = (db.prepare("INSERT INTO people (name) VALUES ('Jo Park') RETURNING id").get() as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 50) RETURNING id").get(txn(db, "x").id, jo) as { id: number }).id;
    expect(closeClaim(db, claim)).toEqual({ received: 0, kept: 50 });
    expect(row(db, claim)).toEqual({ amount: 50, full_amount: null, status: "forgiven" });
  });
});

describe("a shared purchase several friends pay back", () => {
  it("stays open to everyone until it's covered, keeping each payment", () => {
    const { db, card, venmo } = setup();
    insertTransactions(db, card, [{ externalId: "dinner", date: "2026-05-01", name: "HARBOR GRILL", amount: -120 }]);
    insertTransactions(db, venmo, [
      { externalId: "a", date: "2026-05-02", name: 'Jo Park "dinner"', amount: 40 },
      { externalId: "b", date: "2026-05-03", name: 'Sam Rivera "dinner"', amount: 40 },
    ]);
    const someone = (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(SOMEONE) as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 120) RETURNING id").get(txn(db, "dinner").id, someone) as { id: number }).id;
    expect(linkPayback(db, txn(db, "a").id, txn(db, "dinner").id, "Jo Park")).toBe(40);
    expect(linkPayback(db, txn(db, "b").id, txn(db, "dinner").id, "Sam Rivera")).toBe(40);
    const name = () => (db.prepare("SELECT p.name FROM reimbursements r JOIN people p ON p.id = r.person_id WHERE r.id = ?").get(claim) as { name: string }).name;
    expect(name()).toBe(SOMEONE);
    expect(db.prepare("SELECT COUNT(*) AS n FROM reimbursements").get()).toEqual({ n: 1 });
    expect(closeClaim(db, claim)).toEqual({ received: 80, kept: 40 });
    expect(name()).toBe(SOMEONE); // two people paid: no single name
  });

  it("takes the payer's name when one person paid and you close it", () => {
    const { db, card, venmo } = setup();
    insertTransactions(db, card, [{ externalId: "dinner", date: "2026-05-01", name: "HARBOR GRILL", amount: -100 }]);
    insertTransactions(db, venmo, [{ externalId: "a", date: "2026-05-02", name: 'Jo Park "dinner"', amount: 70 }]);
    const someone = (db.prepare("INSERT INTO people (name) VALUES (?) RETURNING id").get(SOMEONE) as { id: number }).id;
    const claim = (db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount) VALUES (?, ?, 100) RETURNING id").get(txn(db, "dinner").id, someone) as { id: number }).id;
    linkPayback(db, txn(db, "a").id, txn(db, "dinner").id, "Jo Park");
    closeClaim(db, claim);
    expect(db.prepare("SELECT p.name, r.amount FROM reimbursements r JOIN people p ON p.id = r.person_id WHERE r.id = ?").get(claim)).toEqual({ name: "Jo Park", amount: 70 });
  });
});
