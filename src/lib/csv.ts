/**
 * CSV import for accounts that can't be linked automatically (Venmo personal accounts,
 * old statements, etc). Recognizes Venmo and PayPal statement exports and any CSV
 * with date / description / amount (or debit + credit) columns: SoFi, Bank of America,
 * Chase, Amex, Apple Card...
 */

export interface ParsedRow {
  date: string; // YYYY-MM-DD
  name: string;
  amount: number; // + in, - out
  externalId?: string;
  notes?: string;
  counterparty?: string;
  /** The statement's own columns for this line (shown under "What the bank says"). */
  raw?: Record<string, string>;
}

const rawOf = (header: string[], r: string[]) =>
  Object.fromEntries(header.map((h, i) => [h.trim() || `Column ${i + 1}`, (r[i] ?? "").trim()]).filter(([, v]) => v));

export interface ParseResult {
  format: "venmo" | "paypal" | "generic";
  rows: ParsedRow[];
  skipped: number;
}

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

export function parseMoney(s: string | undefined): number | null {
  if (s == null) return null;
  let t = s.trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  t = t.replace(/\s/g, "");
  if (t.startsWith("-")) {
    neg = !neg;
    t = t.slice(1);
  } else if (t.startsWith("+")) t = t.slice(1);
  t = t.replace(/[$,]/g, "");
  if (t.startsWith("-")) {
    neg = !neg;
    t = t.slice(1);
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function parseDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

const find = (header: string[], ...names: string[]) =>
  header.findIndex((h) => names.some((n) => h.trim().toLowerCase() === n));
const findLike = (header: string[], ...names: string[]) =>
  header.findIndex((h) => names.some((n) => h.trim().toLowerCase().includes(n)));

export function parseStatement(text: string, opts: { flipSign?: boolean; ownerName?: string } = {}): ParseResult {
  const table = parseCsvText(text.replace(/^﻿/, ""));
  // Venmo exports have a few title lines above the real header.
  const headerIdx = table.findIndex(
    (r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|gross|debit|credit/i.test(c)),
  );
  if (headerIdx < 0) throw new Error("Couldn't find a header row with a date and an amount column.");
  const header = table[headerIdx];
  const body = table.slice(headerIdx + 1);
  const rows: ParsedRow[] = [];
  let skipped = 0;

  const isVenmo = find(header, "datetime") >= 0 && findLike(header, "amount (total)") >= 0;
  const isPaypal = find(header, "gross") >= 0 && find(header, "name") >= 0;

  if (isVenmo) {
    const iId = find(header, "id"),
      iDate = find(header, "datetime"),
      iType = find(header, "type"),
      iStatus = find(header, "status"),
      iNote = find(header, "note"),
      iFrom = find(header, "from"),
      iTo = find(header, "to"),
      iAmt = findLike(header, "amount (total)");
    for (const r of body) {
      const date = parseDate(r[iDate]);
      const amount = parseMoney(r[iAmt]);
      const status = (r[iStatus] ?? "").toLowerCase();
      if (!date || amount == null || amount === 0 || (status && !["complete", "issued", "completed"].includes(status))) {
        skipped++;
        continue;
      }
      const type = (r[iType] ?? "").toLowerCase();
      // Moving money from Venmo to your bank isn't spending.
      const isTransfer = type.includes("transfer");
      const other = amount > 0 ? r[iFrom] : r[iTo];
      const note = (r[iNote] ?? "").trim();
      rows.push({
        date,
        amount,
        externalId: r[iId] ? `venmo-${r[iId]}` : undefined,
        counterparty: other?.trim() || undefined,
        name: isTransfer ? "Venmo transfer" : `Venmo ${amount > 0 ? "from" : "to"} ${other?.trim() || "unknown"}`,
        notes: note || undefined,
        raw: rawOf(header, r),
      });
    }
    return { format: "venmo", rows, skipped };
  }

  if (isPaypal) {
    const iDate = find(header, "date"),
      iName = find(header, "name"),
      iType = find(header, "type"),
      iStatus = find(header, "status"),
      iGross = find(header, "gross"),
      iNet = find(header, "net"),
      iId = findLike(header, "transaction id"),
      iSubject = findLike(header, "subject", "item title", "note");
    for (const r of body) {
      const date = parseDate(r[iDate]);
      const amount = parseMoney(r[iNet >= 0 ? iNet : iGross]);
      const status = (r[iStatus] ?? "").toLowerCase();
      const type = (r[iType] ?? "").toLowerCase();
      // PayPal adds offsetting "bank deposit to PP account" rows for every card-funded payment.
      if (!date || amount == null || amount === 0 || (status && status !== "completed") || type.includes("bank deposit") || type.includes("general authorization")) {
        skipped++;
        continue;
      }
      rows.push({
        date,
        amount,
        externalId: iId >= 0 && r[iId] ? `paypal-${r[iId]}` : undefined,
        name: r[iName]?.trim() || r[iType]?.trim() || "PayPal",
        counterparty: r[iName]?.trim() || undefined,
        notes: iSubject >= 0 ? r[iSubject]?.trim() || undefined : undefined,
        raw: rawOf(header, r),
      });
    }
    return { format: "paypal", rows, skipped };
  }

  const iDate = findLike(header, "posted date", "transaction date", "date");
  const iDesc = findLike(header, "description", "payee", "merchant", "name", "memo");
  const iAmt = find(header, "amount") >= 0 ? find(header, "amount") : findLike(header, "amount");
  const iDebit = findLike(header, "debit", "withdrawal");
  const iCredit = findLike(header, "credit", "deposit");
  const iRef = findLike(header, "reference", "transaction id");
  for (const r of body) {
    const date = parseDate(r[iDate]);
    let amount: number | null = null;
    if (iAmt >= 0) amount = parseMoney(r[iAmt]);
    else {
      const d = parseMoney(r[iDebit]);
      const c = parseMoney(r[iCredit]);
      if (d != null || c != null) amount = (c ?? 0) - Math.abs(d ?? 0);
    }
    if (!date || amount == null || amount === 0) {
      skipped++;
      continue;
    }
    if (opts.flipSign) amount = -amount;
    rows.push({
      date,
      amount,
      name: (r[iDesc] ?? "").trim() || "Transaction",
      externalId: iRef >= 0 && r[iRef] ? `csv-${r[iRef]}` : undefined,
      raw: rawOf(header, r),
    });
  }
  return { format: "generic", rows, skipped };
}
