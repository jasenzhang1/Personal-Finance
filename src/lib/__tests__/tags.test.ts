import { describe, expect, it } from "vitest";
import { categoryId, createDb, ensureCategories } from "../db";
import { insertTransactions } from "../ingest";
import { createTag, deleteTag, updateTag } from "../tags";

const tagOf = (db: ReturnType<typeof createDb>, externalId: string) =>
  (db.prepare("SELECT c.name FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.external_id = ?").get(externalId) as { name: string }).name;

describe("tags", () => {
  it("creates expense and revenue tags; a new tag stands in its own group unless given one", () => {
    const db = createDb();
    const food = createTag(db, { name: "  Desserts ", kind: "expense", group: "Food" });
    const ta = createTag(db, { name: "Tutoring", kind: "income" });
    const solo = createTag(db, { name: "Pottery", kind: "expense" });
    const rows = db.prepare("SELECT id, name, kind, group_name FROM categories WHERE id IN (?, ?, ?) ORDER BY id").all(food, ta, solo);
    expect(rows).toEqual([
      { id: food, name: "Desserts", kind: "expense", group_name: "Food" },
      { id: ta, name: "Tutoring", kind: "income", group_name: "Income" },
      { id: solo, name: "Pottery", kind: "expense", group_name: "Pottery" },
    ]);
    expect(() => createTag(db, { name: "pottery", kind: "expense" })).toThrow(/already a tag/);
  });

  it("deleting a tag moves its transactions to Uncategorized / Other Income instead of losing them", () => {
    const db = createDb();
    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Card', 'Bank', 'credit') RETURNING id").get() as { id: number }).id;
    createTag(db, { name: "Mom", kind: "income" });
    insertTransactions(db, acct, [
      { externalId: "a", date: "2026-11-01", name: "SUGARFISH", amount: -120, category: "Restaurants" },
      { externalId: "b", date: "2026-11-02", name: "Zelle from Mom", amount: 200, category: "Mom" },
    ]);
    expect(deleteTag(db, categoryId(db, "Restaurants"))).toEqual({ moved: 1, to: "Uncategorized" });
    expect(deleteTag(db, categoryId(db, "Mom"))).toEqual({ moved: 1, to: "Other Income" });
    expect([tagOf(db, "a"), tagOf(db, "b")]).toEqual(["Uncategorized", "Other Income"]);
  });

  it("protects the tags the app relies on", () => {
    const db = createDb();
    expect(() => deleteTag(db, categoryId(db, "Reimbursement"))).toThrow(/can't be deleted/);
    expect(() => updateTag(db, categoryId(db, "Uncategorized"), { name: "Misc" })).toThrow(/can't be renamed/);
    updateTag(db, categoryId(db, "Uncategorized"), { icon: "🤷", group: "Misc" }); // icon and group are fine
  });

  it("renamed and deleted starter tags stay that way after a restart, and imports still work", () => {
    const db = createDb();
    updateTag(db, categoryId(db, "Restaurants"), { name: "Food" });
    deleteTag(db, categoryId(db, "Coffee"));
    ensureCategories(db); // what happens every time the app starts
    const names = (db.prepare("SELECT name FROM categories").all() as { name: string }[]).map((r) => r.name);
    expect(names).toContain("Food");
    expect(names).not.toContain("Restaurants");
    expect(names).not.toContain("Coffee");

    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Card', 'Bank', 'credit') RETURNING id").get() as { id: number }).id;
    // "Blue Bottle Coffee" would be guessed as Coffee, which no longer exists
    insertTransactions(db, acct, [{ externalId: "c", date: "2026-11-03", name: "BLUE BOTTLE COFFEE", amount: -6 }]);
    expect(tagOf(db, "c")).toBe("Uncategorized");
  });
});

describe("merging and renaming remember the old name", () => {
  it("imports guessed as a merged tag land in the tag it was merged into", async () => {
    const { mergeTag } = await import("../tags");
    const db = createDb();
    const food = createTag(db, { name: "Food", kind: "expense" });
    mergeTag(db, categoryId(db, "Restaurants"), food);
    updateTag(db, categoryId(db, "Public Transit"), { name: "Subway" });
    const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Card', 'Bank', 'credit') RETURNING id").get() as { id: number }).id;
    insertTransactions(db, acct, [
      { externalId: "s", date: "2026-11-01", name: "SUGARFISH RESTAURANT", amount: -50 }, // keyword guess: Restaurants
      { externalId: "m", date: "2026-11-02", name: "LA METRO TAP CARD", amount: -1.75 }, // keyword guess: Public Transit
    ]);
    expect([tagOf(db, "s"), tagOf(db, "m")]).toEqual(["Food", "Subway"]);
  });
});
