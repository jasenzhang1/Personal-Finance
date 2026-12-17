import { describe, expect, it } from "vitest";
import { createDb } from "../db";
import { insertTransactions } from "../ingest";
import { applyAmazonOrders, DETAILS_KEEPING_AMAZON, noteFor, parseAmazonOrders, shortItemName } from "../amazon";

const HEADER =
  '"Website","Order ID","Order Date","Currency","Unit Price","Total Owed","ASIN","Quantity","Payment Instrument Type","Order Status","Shipment Status","Ship Date","Product Name"';
const line = (id: string, ordered: string, shipped: string, owed: string, name: string, qty = 1, status = "Closed") =>
  `"Amazon.com","${id}","${ordered}T18:22:31Z","USD","${owed}","${owed}","B000TEST","${qty}","Visa - 1111","${status}","Shipped","${shipped}T02:00:00Z","${name}"`;

function setup(charges: { date: string; amount: number; name?: string; notes?: string }[]) {
  const db = createDb();
  const acct = (db.prepare("INSERT INTO accounts (name, institution, type) VALUES ('Card', 'Bank', 'credit') RETURNING id").get() as { id: number }).id;
  insertTransactions(
    db,
    acct,
    charges.map((c, i) => ({ externalId: `c${i}`, date: c.date, name: c.name ?? "AMZN Mktp US*2K4AB1", amount: c.amount, notes: c.notes })),
  );
  const get = (i: number) =>
    db.prepare("SELECT notes, merchant, details FROM transactions WHERE external_id = ?").get(`c${i}`) as { notes: string | null; merchant: string; details: string | null };
  return { db, get };
}

describe("Amazon order history", () => {
  it("reads the Your Orders export and leaves out cancelled lines", () => {
    const csv = [
      HEADER,
      line("111-1", "2026-10-01", "2026-10-02", "21.64", "Anker USB-C Cable, 6ft, Braided"),
      line("111-2", "2026-10-03", "2026-10-04", "9.99", "Notebook", 1, "Cancelled"),
    ].join("\n");
    const r = parseAmazonOrders(csv);
    expect(r.items).toEqual([{ orderId: "111-1", orderDate: "2026-10-01", shipDate: "2026-10-02", name: "Anker USB-C Cable, 6ft, Braided", qty: 1, total: 21.64 }]);
    expect(r.skipped).toBe(1);
  });

  it("reads the older order report columns too", () => {
    const csv = ['"Order Date","Order ID","Title","Quantity","Shipment Date","Item Total"', '"03/15/22","112-9","Desk Lamp","1","03/16/22","$34.50"'].join("\n");
    expect(parseAmazonOrders(csv).items[0]).toMatchObject({ orderId: "112-9", orderDate: "2022-03-15", shipDate: "2022-03-16", total: 34.5 });
  });

  it("rejects a file that isn't an order history", () => {
    expect(() => parseAmazonOrders("Date,Description,Amount\n2026-01-01,x,1")).toThrow(/Amazon order history/);
  });

  it("shortens long product titles for the note", () => {
    expect(shortItemName("Anker USB-C Cable, 6ft, Braided | Fast Charging")).toBe("Anker USB-C Cable");
    expect(noteFor([{ name: "Desk Lamp", qty: 2 }, { name: "Notebook", qty: 1 }] as never)).toBe("Desk Lamp ×2 + Notebook");
    expect(noteFor([{ name: "A item", qty: 1 }, { name: "B", qty: 1 }, { name: "C", qty: 1 }] as never)).toBe("A item + 2 more");
  });

  it("matches a two-item order to its single charge and writes the items as the note", () => {
    const { db, get } = setup([{ date: "2026-10-04", amount: -31.63 }]);
    const r = applyAmazonOrders(db, parseAmazonOrders([HEADER, line("111-1", "2026-10-01", "2026-10-02", "21.64", "Anker USB-C Cable, 6ft"), line("111-1", "2026-10-01", "2026-10-02", "9.99", "Notebook")].join("\n")).items);
    expect(r).toMatchObject({ matched: 1, itemsMatched: 2, unmatched: [] });
    const t = get(0);
    expect(t.notes).toBe("Anker USB-C Cable + Notebook");
    expect(t.merchant).toBe("Amazon");
    expect(JSON.parse(t.details!).amazon.orders).toEqual(["111-1"]);
  });

  it("matches an order that shipped in two boxes to two charges", () => {
    const { db, get } = setup([
      { date: "2026-10-03", amount: -12 },
      { date: "2026-10-09", amount: -40 },
    ]);
    const items = parseAmazonOrders([HEADER, line("111-5", "2026-10-01", "2026-10-02", "12.00", "Socks"), line("111-5", "2026-10-01", "2026-10-08", "40.00", "Boots")].join("\n")).items;
    expect(applyAmazonOrders(db, items).matched).toBe(2);
    expect(get(0).notes).toBe("Socks");
    expect(get(1).notes).toBe("Boots");
  });

  it("keeps your own note, skips orders already matched, and reports what has no charge", () => {
    const { db, get } = setup([{ date: "2026-10-04", amount: -21.64, notes: "for the car" }]);
    const items = parseAmazonOrders([HEADER, line("111-1", "2026-10-01", "2026-10-02", "21.64", "Phone mount"), line("111-7", "2026-10-01", "2026-10-02", "5.00", "Gift card item")].join("\n")).items;
    const first = applyAmazonOrders(db, items);
    expect(first).toMatchObject({ matched: 1, notesKept: 1 });
    expect(first.unmatched.map((u) => u.orderId)).toEqual(["111-7"]);
    expect(get(0).notes).toBe("for the car");
    const again = applyAmazonOrders(db, items);
    expect(again).toMatchObject({ matched: 0, alreadyDone: 1 });
  });

  it("doesn't match a charge from long after the box shipped, or a non-Amazon charge", () => {
    const { db } = setup([
      { date: "2026-11-20", amount: -21.64 },
      { date: "2026-10-03", amount: -21.64, name: "CORNER DELI" },
    ]);
    const r = applyAmazonOrders(db, parseAmazonOrders([HEADER, line("111-1", "2026-10-01", "2026-10-02", "21.64", "Lamp")].join("\n")).items);
    expect(r.matched).toBe(0);
  });

  it("a bank resync keeps the matched order on the transaction", () => {
    const { db, get } = setup([{ date: "2026-10-04", amount: -21.64 }]);
    applyAmazonOrders(db, parseAmazonOrders([HEADER, line("111-1", "2026-10-01", "2026-10-02", "21.64", "Lamp")].join("\n")).items);
    const fresh = JSON.stringify({ merchant_name: "Amazon" });
    db.prepare(`UPDATE transactions SET details = ${DETAILS_KEEPING_AMAZON} WHERE external_id = ?`).run(fresh, fresh, "c0");
    const d = JSON.parse(get(0).details!);
    expect(d.merchant_name).toBe("Amazon");
    expect(d.amazon.items[0].name).toBe("Lamp");
  });
});
