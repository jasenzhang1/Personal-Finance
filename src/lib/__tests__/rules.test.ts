import { describe, expect, it } from "vitest";
import { categoryId, createDb } from "../db";
import { insertTransactions } from "../ingest";
import { createRule } from "../rules";
import { suggestRules, type TaggedRow } from "../suggest";

function setup() {
  const db = createDb();
  const acct = (name: string, type: string) =>
    (db.prepare("INSERT INTO accounts (name, institution, type) VALUES (?, 'Bank', ?) RETURNING id").get(name, type) as { id: number }).id;
  return { db, checking: acct("Checking", "cash"), card: acct("Card", "credit"), venmo: acct("Venmo", "wallet") };
}
const row = (db: ReturnType<typeof createDb>, ext: string) =>
  db.prepare("SELECT t.hidden, c.name AS tag, c.kind FROM transactions t JOIN categories c ON c.id = t.category_id WHERE external_id = ?").get(ext) as {
    hidden: number;
    tag: string;
    kind: string;
  };

describe("hide rules", () => {
  it("hides paying your own card on both sides, and keeps it out of totals", () => {
    const { db, checking, card } = setup();
    createRule(db, { match: "PAYMENT TO CRD", hide: true, accountId: checking });
    createRule(db, { match: "PAYMENT - THANK YOU", hide: true, accountId: card });
    insertTransactions(db, checking, [{ externalId: "a", date: "2026-05-07", name: "ONLINE BANKING PAYMENT TO CRD 1234", amount: -1210.4 }]);
    insertTransactions(db, card, [
      { externalId: "b", date: "2026-05-07", name: "PAYMENT - THANK YOU", amount: 1210.4 },
      { externalId: "c", date: "2026-05-08", name: "TRADER JOE'S", amount: -40 },
    ]);
    expect(row(db, "a").hidden).toBe(1);
    expect(row(db, "b").hidden).toBe(1);
    expect(row(db, "c").hidden).toBe(0);
    const visible = db.prepare("SELECT COUNT(*) AS n FROM txn_view WHERE account_hidden = 0 AND hidden = 0").get() as { n: number };
    expect(visible.n).toBe(1);
  });

  it("can be limited to one account, so the checking 'Venmo' line hides but the Venmo payment stays", () => {
    const { db, checking, venmo } = setup();
    createRule(db, { match: "venmo", hide: true, accountId: checking });
    insertTransactions(db, checking, [{ externalId: "chk", date: "2026-01-05", name: "VENMO DES:PAYMENT", amount: -1480.5 }]);
    insertTransactions(db, venmo, [{ externalId: "ven", date: "2026-01-02", name: "Sam Rivera rent share", merchant: "Venmo: Sam Rivera", amount: -1480.5, category: "Rent" }]);
    expect(row(db, "chk").hidden).toBe(1);
    expect(row(db, "ven")).toEqual({ hidden: 0, tag: "Rent", kind: "expense" });
  });

  it("can be limited to money in or out", () => {
    const { db, checking } = setup();
    createRule(db, { match: "SOFI SECURITIES", categoryId: categoryId(db, "Investing"), direction: "out" });
    insertTransactions(db, checking, [
      { externalId: "out", date: "2026-01-06", name: "SOFI SECURITIES DES:ACH", amount: -150 },
      { externalId: "in", date: "2026-02-06", name: "SOFI SECURITIES DES:ACH", amount: 300 },
    ]);
    expect(row(db, "out").tag).toBe("Investing");
    expect(row(db, "in").tag).not.toBe("Investing");
  });

  it("applies to transactions you already have when you add it", () => {
    const { db, checking } = setup();
    insertTransactions(db, checking, [
      { externalId: "x", date: "2026-03-01", name: "PAYPAL DES:TRANSFER", amount: 2000 },
      { externalId: "y", date: "2026-03-02", name: "PAYPAL DES:TRANSFER", amount: 480.25 },
    ]);
    expect(createRule(db, { match: "PAYPAL DES:TRANSFER", hide: true, accountId: checking }).applied).toBe(2);
    expect([row(db, "x").hidden, row(db, "y").hidden]).toEqual([1, 1]);
  });

  it("an existing database gets the Investing tag kind", () => {
    const { db } = setup();
    expect(db.prepare("SELECT kind FROM categories WHERE name = 'Investing'").get()).toEqual({ kind: "investing" });
  });
});

describe("rule suggestions", () => {
  const r = (merchant: string, category: string, reviewed = 1, kind = "expense"): TaggedRow => ({
    merchant,
    category,
    category_id: category.length,
    icon: "",
    kind,
    reviewed,
  });

  it("suggests a rule when you keep tagging a place the same way", () => {
    const s = suggestRules([r("MTA", "Subway"), r("MTA", "Subway"), r("MTA", "Subway", 0), r("mta ", "Transit", 0)], []);
    expect(s).toEqual([{ match_text: "MTA", category_id: 6, category: "Subway", icon: "", times: 2, wouldChange: 1 }]);
  });

  it("groups Venmo payments by person, ignoring the note", () => {
    const s = suggestRules([r('Sam Rivera "January rent"', "Rent"), r('Sam Rivera "rent share"', "Rent")], []);
    expect(s.map((x) => [x.match_text, x.category, x.times])).toEqual([["Sam Rivera", "Rent", 2]]);
  });

  it("doesn't suggest when your choices disagree, only once, undecided tags, or a rule exists", () => {
    expect(suggestRules([r("Amazon", "Keepsakes"), r("Amazon", "Gifts"), r("Amazon", "Clothes")], [])).toEqual([]);
    expect(suggestRules([r("Craft Store", "Pottery")], [])).toEqual([]);
    expect(suggestRules([r("Zelle", "Uncategorized"), r("Zelle", "Uncategorized")], [])).toEqual([]);
    expect(suggestRules([r("Trader Joe's", "Groceries"), r("Trader Joe's", "Groceries")], [{ match_text: "trader joe" }])).toEqual([]);
  });
});
