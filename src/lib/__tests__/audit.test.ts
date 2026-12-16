import { describe, expect, it } from "vitest";
import { bucketOf, compareStatement, findGaps } from "../audit";

describe("check everything", () => {
  it("puts every transaction in exactly one bucket", () => {
    expect(bucketOf({ hidden: 1, kind: "expense", category: "Food" })).toBe("hidden");
    expect(bucketOf({ hidden: 0, kind: "expense", category: "Uncategorized" })).toBe("untagged");
    expect(bucketOf({ hidden: 0, kind: null, category: null })).toBe("untagged");
    expect(bucketOf({ hidden: 0, kind: "reimbursement", category: "Reimbursement" })).toBe("payback");
    expect(bucketOf({ hidden: 0, kind: "transfer", category: "Transfer" })).toBe("transfer");
  });

  it("finds a stretch with no transactions in a busy account", () => {
    const busy = Array.from({ length: 40 }, (_, i) => `2026-03-${String((i % 28) + 1).padStart(2, "0")}`);
    const dates = [...busy, "2026-05-02", "2026-05-03", "2026-05-04"];
    expect(findGaps(dates)).toEqual([{ from: "2026-03-28", to: "2026-05-02", days: 35 }]);
    expect(findGaps([...busy, "2026-04-12"])).toEqual([]); // two quiet weeks is normal
    expect(findGaps(["2026-01-01", "2026-03-01"])).toEqual([]); // too few to judge
  });

  it("lines a statement up against the app and lists what's missing on each side", () => {
    const r = compareStatement(
      [
        { date: "2026-04-01", name: "CORNER DELI", amount: -12.5 },
        { date: "2026-04-03", name: "HARBOR GRILL", amount: -40 },
        { date: "2026-04-05", name: "HARBOR GRILL", amount: -40 },
        { date: "2026-04-09", name: "BOOK NOOK", amount: -18 },
      ],
      [
        { id: 1, date: "2026-04-02", name: "Corner Deli", amount: -12.5, account: "Card" }, // posted a day later
        { id: 2, date: "2026-04-03", name: "Harbor Grill", amount: -40, account: "Card" },
        { id: 3, date: "2026-04-07", name: "Pottery Shop", amount: -25, account: "Card" },
      ],
    );
    expect(r.matched).toBe(2);
    expect(r.missing.map((m) => `${m.date} ${m.name}`)).toEqual(["2026-04-05 HARBOR GRILL", "2026-04-09 BOOK NOOK"]);
    expect(r.extra.map((t) => t.id)).toEqual([3]);
    expect([r.from, r.to]).toEqual(["2026-04-01", "2026-04-09"]);
  });
});
