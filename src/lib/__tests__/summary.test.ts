import { describe, expect, it } from "vitest";
import { buildTagStacks, buildYearGrid, niceMax, placeTotals, type SummaryItem } from "../summary";

let nextId = 1;
const item = (date: string, merchant: string, amount: number, category = "Food", category_id = 1, group_name = "Food"): SummaryItem => ({
  id: nextId++,
  date,
  merchant,
  item: null,
  amount,
  category_id,
  category,
  icon: "🍽️",
  group_name,
  account: "Card",
});

describe("monthly tag stacks", () => {
  const items = [
    item("2026-11-20", "Harbor Grill", 180.5),
    item("2026-11-02", "Pizza Place", 62.4),
    item("2026-11-09", "Poke Bar", 15.75),
    item("2026-11-05", "MTA", 2.9, "Subway", 2, "Transportation"),
    item("2026-11-25", "MTA", 2.9, "Subway", 2, "Transportation"),
  ];

  it("stacks each tag's purchases oldest first (oldest is drawn at the bottom)", () => {
    const [food] = buildTagStacks(items);
    expect(food.category).toBe("Food");
    expect(food.items.map((i) => i.date)).toEqual(["2026-11-02", "2026-11-09", "2026-11-20"]);
  });

  it("orders tags by total and adds them up to the cent", () => {
    const stacks = buildTagStacks(items);
    expect(stacks.map((s) => [s.category, s.total, s.count])).toEqual([
      ["Food", 258.65, 3],
      ["Subway", 5.8, 2],
    ]);
  });

  it("nets refunds within a tag and drops tags that come to zero", () => {
    const stacks = buildTagStacks([item("2026-11-01", "Uniqlo", 109.8, "Clothes", 3), item("2026-11-04", "Uniqlo", -109.8, "Clothes", 3)]);
    expect(stacks).toEqual([]);
  });

  it("ranks places within a tag by what they cost in total", () => {
    const places = placeTotals([item("2026-11-01", "Taco Stand", 11.5), item("2026-11-08", "Harbor Grill", 40), item("2026-11-15", "taco stand ", 12)]);
    expect(places.map((p) => [p.merchant, p.total, p.count, p.first, p.last])).toEqual([
      ["Taco Stand", 23.5, 2, "2026-11-01", "2026-11-15"],
      ["Harbor Grill", 40, 1, "2026-11-08", "2026-11-08"],
    ].sort((a, b) => (b[1] as number) - (a[1] as number)));
  });
});

describe("axis", () => {
  it("rounds the top of the axis up to a friendly number", () => {
    expect(niceMax(273.02)).toBe(500);
    expect(niceMax(190)).toBe(200);
    expect(niceMax(1480.5)).toBe(2000);
    expect(niceMax(2.4)).toBe(2.5);
    expect(niceMax(0)).toBe(1);
  });
});

describe("year grid", () => {
  const tags = [
    { id: 1, name: "Food", icon: "🍽️", group_name: "Food" },
    { id: 2, name: "Groceries", icon: "🛒", group_name: "Food" },
    { id: 3, name: "Rent", icon: "🏠", group_name: "Rent" },
    { id: 4, name: "Gambling", icon: "🎰", group_name: "Fun" },
  ];
  const { rows, totals, total } = buildYearGrid(
    [
      { category_id: 1, month: 1, amount: 100 },
      { category_id: 2, month: 1, amount: 20.5 },
      { category_id: 1, month: 2, amount: 50 },
      { category_id: 3, month: 2, amount: 1480.5 },
    ],
    tags,
  );

  it("adds a subtotal under groups with more than one tag, like the spreadsheet", () => {
    expect(rows.map((r) => `${r.type}:${r.label}`)).toEqual(["tag:Food", "tag:Groceries", "subtotal:Food", "tag:Rent"]);
    expect(rows[2].months.slice(0, 2)).toEqual([120.5, 50]);
  });

  it("leaves out tags with nothing all year and totals each month once", () => {
    expect(rows.some((r) => r.label === "Gambling")).toBe(false);
    expect(totals.slice(0, 3)).toEqual([120.5, 1530.5, 0]);
    expect(total).toBe(1651);
  });
});
