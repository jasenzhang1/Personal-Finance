import type { Database } from "./sqlite";
import { parseCsvText, parseDate, parseMoney } from "./csv";

/**
 * Amazon order history → the Amazon charges already in the app.
 *
 * Amazon has no API for your orders, but it lets you download them: Account → "Request Your Data"
 * → "Your Orders". The zip holds Retail.OrderHistory.1.csv, one line per item. (Older "order
 * history reports" use Title / Item Total / Shipment Date columns; both are read.)
 *
 * Amazon charges your card when a shipment leaves, so one order can be several charges and one
 * charge can be several items. Each order is tried as its shipments, then as one charge, then
 * item by item; the closest date wins. A matched charge gets the items written into its note
 * (unless you already wrote one) and the order kept in its details. Nothing new is added.
 */

export interface AmazonItem {
  orderId: string;
  orderDate: string;
  shipDate?: string;
  name: string;
  qty: number;
  total: number; // what this line cost, tax and shipping included, positive
}

const find = (header: string[], ...names: string[]) => header.findIndex((h) => names.includes(h.trim().toLowerCase()));

export function parseAmazonOrders(text: string): { items: AmazonItem[]; skipped: number } {
  const table = parseCsvText(text.replace(/^﻿/, ""));
  const headerIdx = table.findIndex((r) => find(r, "order id") >= 0 && find(r, "order date") >= 0);
  if (headerIdx < 0) throw new Error("This doesn't look like an Amazon order history file (no Order ID / Order Date columns).");
  const header = table[headerIdx];
  const iId = find(header, "order id"),
    iDate = find(header, "order date"),
    iShip = find(header, "ship date", "shipment date"),
    iName = find(header, "product name", "title"),
    iQty = find(header, "quantity"),
    iTotal = find(header, "total owed", "item total"),
    iStatus = find(header, "order status");
  if (iTotal < 0) throw new Error("Couldn't find the Total Owed (or Item Total) column in this file.");

  const items: AmazonItem[] = [];
  let skipped = 0;
  for (const r of table.slice(headerIdx + 1)) {
    const cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim().replace(/^'+|'+$/g, "") : "");
    const orderId = cell(iId);
    const orderDate = parseDate(cell(iDate));
    const total = parseMoney(cell(iTotal));
    if (!orderId || !orderDate || total == null || total <= 0 || /cancel/i.test(cell(iStatus))) {
      skipped++;
      continue;
    }
    items.push({
      orderId,
      orderDate,
      shipDate: parseDate(cell(iShip)) ?? undefined,
      name: cell(iName) || "Amazon item",
      qty: Number(cell(iQty)) || 1,
      total: Math.round(total * 100) / 100,
    });
  }
  return { items, skipped };
}

/** "Anker USB-C Cable, 6ft, Braided | Fast Charging" → "Anker USB-C Cable". */
export function shortItemName(name: string, max = 50) {
  let s = name.replace(/\s+/g, " ").trim();
  const cut = s.search(/,\s| \| | - | – | \(/);
  if (cut >= 12) s = s.slice(0, cut);
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

export function noteFor(items: AmazonItem[]) {
  const names = items.map((i) => shortItemName(i.name) + (i.qty > 1 ? ` ×${i.qty}` : ""));
  if (names.length <= 2) return names.join(" + ");
  return `${names[0]} + ${names.length - 1} more`;
}

interface Charge {
  id: number;
  date: string;
  amount: number;
}

interface Candidate {
  orderId: string;
  items: number[]; // indexes into the item list
  total: number;
  date: string;
  priority: number; // 0 shipment, 1 whole order, 2 single item
}

const days = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/** Pairs groups of items with charges. Each item and each charge is used at most once. */
export function matchOrders(items: AmazonItem[], charges: Charge[]): { chargeId: number; items: number[] }[] {
  const cands: Candidate[] = [];
  const seen = new Set<string>();
  const add = (c: Candidate) => {
    const key = c.items.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    cands.push(c);
  };
  const byOrder = new Map<string, number[]>();
  items.forEach((it, i) => byOrder.set(it.orderId, [...(byOrder.get(it.orderId) ?? []), i]));
  const sum = (idx: number[]) => Math.round(idx.reduce((s, i) => s + items[i].total, 0) * 100) / 100;
  const dateOf = (idx: number[]) => idx.map((i) => items[i].shipDate ?? items[i].orderDate).sort().at(-1)!;

  for (const [orderId, idx] of byOrder) {
    const ships = new Map<string, number[]>();
    for (const i of idx) {
      const k = items[i].shipDate ?? "";
      ships.set(k, [...(ships.get(k) ?? []), i]);
    }
    for (const s of ships.values()) add({ orderId, items: s, total: sum(s), date: dateOf(s), priority: 0 });
    add({ orderId, items: idx, total: sum(idx), date: dateOf(idx), priority: 1 });
    for (const i of idx) add({ orderId, items: [i], total: items[i].total, date: dateOf([i]), priority: 2 });
  }

  const pairs: { c: Candidate; charge: Charge; dist: number }[] = [];
  for (const c of cands) {
    const shipped = c.items.every((i) => items[i].shipDate);
    for (const ch of charges) {
      if (Math.abs(-ch.amount - c.total) > 0.005) continue;
      const d = days(ch.date, c.date);
      // A card posts a few days after the box ships; with no ship date, allow for back-orders.
      if (shipped ? d < -3 || d > 7 : d < -1 || d > 30) continue;
      pairs.push({ c, charge: ch, dist: Math.abs(d) });
    }
  }
  pairs.sort((a, b) => a.c.priority - b.c.priority || a.dist - b.dist || a.charge.id - b.charge.id);

  const usedItem = new Set<number>();
  const usedCharge = new Set<number>();
  const out: { chargeId: number; items: number[] }[] = [];
  for (const p of pairs) {
    if (usedCharge.has(p.charge.id) || p.c.items.some((i) => usedItem.has(i))) continue;
    usedCharge.add(p.charge.id);
    p.c.items.forEach((i) => usedItem.add(i));
    out.push({ chargeId: p.charge.id, items: p.c.items });
  }
  return out;
}

export interface AmazonImportResult {
  items: number;
  matched: number; // charges filled in
  itemsMatched: number;
  alreadyDone: number; // items from orders matched on an earlier import
  notesKept: number; // charges that already had your own note
  unmatched: { orderId: string; date: string; name: string; total: number }[];
}

type AmazonDetails = { orders: string[]; items: { name: string; qty: number; total: number; orderId: string }[] };

export function applyAmazonOrders(db: Database, all: AmazonItem[]): AmazonImportResult {
  const rows = db
    .prepare(
      `SELECT id, date, amount, notes, merchant, details FROM transactions
       WHERE (lower(name) LIKE '%amazon%' OR lower(name) LIKE '%amzn%' OR lower(COALESCE(merchant, '')) LIKE '%amazon%')`,
    )
    .all() as { id: number; date: string; amount: number; notes: string | null; merchant: string | null; details: string | null }[];

  const parse = (s: string | null): Record<string, unknown> => {
    try {
      return s ? (JSON.parse(s) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  const doneOrders = new Set<string>();
  const free: Charge[] = [];
  for (const r of rows) {
    const az = parse(r.details).amazon as AmazonDetails | undefined;
    if (az) az.orders.forEach((o) => doneOrders.add(o));
    else if (r.amount < 0) free.push(r);
  }

  const items = all.filter((i) => !doneOrders.has(i.orderId));
  const matches = matchOrders(items, free);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const upd = db.prepare("UPDATE transactions SET notes = ?, merchant = ?, details = ? WHERE id = ?");
  let notesKept = 0;
  const matchedItems = new Set<number>();

  db.transaction(() => {
    for (const m of matches) {
      const t = byId.get(m.chargeId)!;
      const its = m.items.map((i) => items[i]);
      m.items.forEach((i) => matchedItems.add(i));
      const details = parse(t.details);
      details.amazon = {
        orders: [...new Set(its.map((i) => i.orderId))],
        items: its.map((i) => ({ name: i.name, qty: i.qty, total: i.total, orderId: i.orderId })),
      } satisfies AmazonDetails;
      const hasNote = !!t.notes?.trim();
      if (hasNote) notesKept++;
      // Keep a name you picked; replace the bank's "AMZN Mktp US*2K4…" with plain "Amazon".
      const merchant = !t.merchant || /amzn|mktp|\*|\d{3}/i.test(t.merchant) ? "Amazon" : t.merchant;
      upd.run(hasNote ? t.notes : noteFor(its), merchant, JSON.stringify(details), t.id);
    }
  })();

  const unmatched = items
    .map((it, i) => ({ it, i }))
    .filter(({ i }) => !matchedItems.has(i))
    .map(({ it }) => ({ orderId: it.orderId, date: it.shipDate ?? it.orderDate, name: shortItemName(it.name, 70), total: it.total }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return {
    items: all.length,
    matched: matches.length,
    itemsMatched: matchedItems.size,
    alreadyDone: all.length - items.length,
    notesKept,
    unmatched,
  };
}

/**
 * SQL for "set details to ?, but keep the Amazon order on it": a bank resync rewrites details,
 * and the items you matched shouldn't disappear with it. Bind the new details twice.
 */
export const DETAILS_KEEPING_AMAZON = `CASE WHEN json_valid(details) AND json_type(details, '$.amazon') = 'object'
  THEN json_set(COALESCE(?, '{}'), '$.amazon', json(json_extract(details, '$.amazon'))) ELSE ? END`;
