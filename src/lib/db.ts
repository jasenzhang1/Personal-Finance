import { Database } from "./sqlite";
import fs from "node:fs";
import path from "node:path";
import { looksRaw, peerMemo, pickMerchant } from "./merchant";
import { DEFAULT_CATEGORIES, FALLBACK_CATEGORY, PROTECTED_CATEGORIES, type CategoryKind } from "./categories";

/**
 * Money convention used everywhere in the app:
 *   amount > 0  -> money coming IN  (paycheck, a friend paying you back)
 *   amount < 0  -> money going OUT  (a purchase, a bill)
 * Plaid uses the opposite sign; we flip it on import.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS plaid_items (
  id              INTEGER PRIMARY KEY,
  item_id         TEXT NOT NULL UNIQUE,
  access_token    TEXT NOT NULL,           -- AES-256-GCM encrypted
  institution_id  TEXT,
  institution_name TEXT,
  cursor          TEXT,
  last_synced_at  TEXT,
  error           TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS accounts (
  id                INTEGER PRIMARY KEY,
  plaid_item_id     INTEGER REFERENCES plaid_items(id) ON DELETE CASCADE,
  external_id       TEXT UNIQUE,
  name              TEXT NOT NULL,
  institution       TEXT NOT NULL,
  type              TEXT NOT NULL CHECK (type IN ('cash','credit','investment','loan','wallet','other')),
  subtype           TEXT,
  mask              TEXT,
  balance           REAL NOT NULL DEFAULT 0,  -- credit/loan balances stored as positive amounts owed
  available_balance REAL,
  credit_limit      REAL,
  currency          TEXT NOT NULL DEFAULT 'USD',
  source            TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('plaid','csv','manual','demo')),
  hidden            INTEGER NOT NULL DEFAULT 0,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  group_name  TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '•',
  kind        TEXT NOT NULL CHECK (kind IN ('income','expense','transfer','reimbursement','investing')),
  sort        INTEGER NOT NULL DEFAULT 0
);

-- A color per section of tags (Food, Transportation…), like the spreadsheet's chips.
CREATE TABLE IF NOT EXISTS group_colors (
  name   TEXT PRIMARY KEY COLLATE NOCASE,
  color  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY,
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  external_id  TEXT UNIQUE,
  date         TEXT NOT NULL,              -- YYYY-MM-DD
  name         TEXT NOT NULL,              -- raw description from the bank
  merchant     TEXT,                       -- cleaned-up display name
  amount       REAL NOT NULL,              -- + in, - out
  category_id  INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  pending      INTEGER NOT NULL DEFAULT 0,
  notes        TEXT,
  reviewed     INTEGER NOT NULL DEFAULT 0,
  hidden       INTEGER NOT NULL DEFAULT 0,  -- left out of every table and total (e.g. paying your own card)
  details      TEXT,                        -- everything the bank sent (JSON): full description, address, website…
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_txn_account ON transactions(account_id);

CREATE TABLE IF NOT EXISTS people (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  aliases    TEXT NOT NULL DEFAULT '',     -- comma-separated: venmo handle, full name, nickname
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- "Someone owes me for part of this expense"
CREATE TABLE IF NOT EXISTS reimbursements (
  id              INTEGER PRIMARY KEY,
  expense_txn_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  person_id       INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  amount          REAL NOT NULL CHECK (amount > 0),
  note            TEXT,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','settled','forgiven')),
  auto            INTEGER NOT NULL DEFAULT 0,  -- 1 = made by linking a payment to the purchase it pays back
  full_amount     REAL,                        -- what was owed before you closed it and kept the rest as your share
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_reimb_expense ON reimbursements(expense_txn_id);

-- Links an incoming payment (e.g. a Venmo from a friend) to what it pays back.
-- One payment can cover several reimbursements and vice-versa.
CREATE TABLE IF NOT EXISTS reimbursement_matches (
  id                INTEGER PRIMARY KEY,
  reimbursement_id  INTEGER NOT NULL REFERENCES reimbursements(id) ON DELETE CASCADE,
  payment_txn_id    INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  amount            REAL NOT NULL CHECK (amount > 0),
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (reimbursement_id, payment_txn_id)
);

CREATE TABLE IF NOT EXISTS budgets (
  category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
  amount      REAL NOT NULL CHECK (amount >= 0)
);

CREATE TABLE IF NOT EXISTS rules (
  id          INTEGER PRIMARY KEY,
  match_text  TEXT NOT NULL,               -- case-insensitive "contains"
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  rename_to   TEXT,
  hide        INTEGER NOT NULL DEFAULT 0,  -- also hide matching transactions
  account_id  INTEGER REFERENCES accounts(id) ON DELETE CASCADE,  -- only this account (null = any)
  direction   TEXT CHECK (direction IN ('in','out')),               -- only money in / out (null = both)
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Old names of tags you renamed or merged, so imports guessing "Restaurants" land in your "Food".
CREATE TABLE IF NOT EXISTS category_aliases (
  name        TEXT PRIMARY KEY COLLATE NOCASE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS securities (
  id          INTEGER PRIMARY KEY,
  external_id TEXT UNIQUE,
  ticker      TEXT,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'equity',   -- equity | etf | mutual fund | fixed income | crypto | cash
  price       REAL,
  price_date  TEXT
);

CREATE TABLE IF NOT EXISTS holdings (
  id          INTEGER PRIMARY KEY,
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  security_id INTEGER NOT NULL REFERENCES securities(id) ON DELETE CASCADE,
  quantity    REAL NOT NULL,
  cost_basis  REAL,                        -- total, not per share
  value       REAL NOT NULL,
  UNIQUE (account_id, security_id)
);

-- Daily balance history, used for net worth and portfolio performance charts.
CREATE TABLE IF NOT EXISTS balance_snapshots (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  balance    REAL NOT NULL,
  PRIMARY KEY (account_id, date)
);

`;

/** Views are recreated on every start so they always match the current columns. */
const VIEWS = `
DROP VIEW IF EXISTS claim_view;
DROP VIEW IF EXISTS txn_view;

-- One row per claim with how much has come back so far.
CREATE VIEW claim_view AS
SELECT r.id, r.expense_txn_id, r.person_id, r.amount, r.full_amount, r.note, r.status, r.created_at, r.closed_at,
       p.name AS person, p.aliases,
       COALESCE((SELECT SUM(m.amount) FROM reimbursement_matches m WHERE m.reimbursement_id = r.id), 0) AS received
FROM reimbursements r JOIN people p ON p.id = r.person_id;

-- Transactions enriched with account, category and "how much of this is really mine".
CREATE VIEW txn_view AS
SELECT t.id, t.account_id, t.date, t.name, t.merchant, t.amount, t.pending, t.notes, t.reviewed, t.hidden,
       a.name AS account_name, a.institution, a.type AS account_type, a.hidden AS account_hidden,
       c.id AS category_id, c.name AS category, c.icon, c.kind, c.group_name,
       COALESCE((SELECT SUM(r.amount) FROM reimbursements r WHERE r.expense_txn_id = t.id AND r.status != 'forgiven'), 0) AS owed,
       (SELECT COUNT(*) FROM reimbursements r WHERE r.expense_txn_id = t.id) AS claim_count,
       COALESCE((SELECT SUM(m.amount) FROM reimbursement_matches m WHERE m.payment_txn_id = t.id), 0) AS matched_in
FROM transactions t
JOIN accounts a ON a.id = t.account_id
LEFT JOIN categories c ON c.id = t.category_id;
`;

type GlobalWithDb = typeof globalThis & { __financeDb?: Database };

function open(file: string): Database {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrate(db);
  db.exec(VIEWS);
  ensureCategories(db);
  return db;
}

const hasColumn = (db: Database, table: string, col: string) =>
  (db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).some((c) => c.name === col);

/** Brings a database made by an older version up to date. Safe to run every start. */
function migrate(db: Database) {
  if (!hasColumn(db, "transactions", "details")) db.exec("ALTER TABLE transactions ADD COLUMN details TEXT");
  if (!hasColumn(db, "reimbursements", "auto")) db.exec("ALTER TABLE reimbursements ADD COLUMN auto INTEGER NOT NULL DEFAULT 0");
  if (!hasColumn(db, "reimbursements", "full_amount")) db.exec("ALTER TABLE reimbursements ADD COLUMN full_amount REAL");
  if (!hasColumn(db, "transactions", "hidden")) db.exec("ALTER TABLE transactions ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
  if (!hasColumn(db, "rules", "hide")) {
    db.exec(`ALTER TABLE rules ADD COLUMN hide INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE rules ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE;
      ALTER TABLE rules ADD COLUMN direction TEXT CHECK (direction IN ('in','out'));`);
  }
  // Older databases only allowed four kinds of tag; add 'investing' (SQLite needs a table rebuild for that).
  const catSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'categories'").get() as { sql: string }).sql;
  if (!catSql.includes("'investing'")) {
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(`DROP VIEW IF EXISTS claim_view;
          DROP VIEW IF EXISTS txn_view;
          CREATE TABLE categories_new (
            id          INTEGER PRIMARY KEY,
            name        TEXT NOT NULL UNIQUE,
            group_name  TEXT NOT NULL,
            icon        TEXT NOT NULL DEFAULT '•',
            kind        TEXT NOT NULL CHECK (kind IN ('income','expense','transfer','reimbursement','investing')),
            sort        INTEGER NOT NULL DEFAULT 0
          );
          INSERT INTO categories_new (id, name, group_name, icon, kind, sort) SELECT id, name, group_name, icon, kind, sort FROM categories;
          DROP TABLE categories;
          ALTER TABLE categories_new RENAME TO categories;`);
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }
  // The old "Investment Contribution" transfer tag becomes "Investing": not spending, but shown on its own.
  db.exec(`UPDATE categories SET name = 'Investing', group_name = 'Investing', icon = '📈', kind = 'investing'
    WHERE name = 'Investment Contribution' AND NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Investing')`);
  recleanMerchants(db);
}

/**
 * Names still showing raw bank text ("Tst*Pigya", "Checkcard", "… DES:… INDN:…") get the
 * cleaner name. Names you typed yourself never look like that, so they are left alone.
 */
export function recleanMerchants(db: Database) {
  const rows = db.prepare("SELECT id, name, merchant, notes, details FROM transactions").all() as { id: number; name: string; merchant: string | null; notes: string | null; details: string | null }[];
  const set = db.prepare("UPDATE transactions SET merchant = ? WHERE id = ?");
  // A peer payment's memo ("pizza") becomes the note, so the row reads what it was for.
  const note = db.prepare("UPDATE transactions SET notes = ? WHERE id = ? AND (notes IS NULL OR notes = '')");
  db.transaction(() => {
    for (const r of rows) {
      if (r.merchant && !looksRaw(r.merchant)) continue;
      let bank: string | null = null;
      try {
        bank = r.details ? (JSON.parse(r.details).merchant_name ?? null) : null;
      } catch {}
      const next = pickMerchant(r.name, bank);
      if (next && next !== r.merchant) set.run(next, r.id);
      const memo = peerMemo(r.name);
      if (memo && !r.notes) note.run(memo, r.id);
    }
  })();
}

/**
 * Seeds the starter tags into a new database. After that the tag list is yours: tags you
 * rename or delete stay that way. Only the few the app depends on are put back if missing.
 */
export function ensureCategories(db: Database) {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO categories (name, group_name, icon, kind, sort) VALUES (?, ?, ?, ?, ?)",
  );
  const empty = (db.prepare("SELECT COUNT(*) AS n FROM categories").get() as { n: number }).n === 0;
  db.transaction(() => {
    DEFAULT_CATEGORIES.forEach((c, i) => {
      if (empty || PROTECTED_CATEGORIES.includes(c.name)) insert.run(c.name, c.group, c.icon, c.kind, i);
    });
  })();
}

export function getDb(): Database {
  const g = globalThis as GlobalWithDb;
  if (!g.__financeDb) {
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "finance.db");
    g.__financeDb = open(file);
  }
  return g.__financeDb;
}

/** For tests and scripts. */
export function createDb(file = ":memory:") {
  return open(file);
}

export function categoryId(db: Database, name: string): number {
  const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number } | undefined;
  if (!row) throw new Error(`Unknown category: ${name}`);
  return row.id;
}

/**
 * Like categoryId, but never fails: if that tag was renamed or deleted, uses the fallback
 * for its kind (a starter tag's own kind, otherwise money in = income, money out = expense).
 */
export function resolveCategory(db: Database, name: string, amount?: number): number {
  const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number } | undefined;
  if (row) return row.id;
  const alias = db.prepare("SELECT category_id FROM category_aliases WHERE name = ?").get(name) as { category_id: number } | undefined;
  if (alias) return alias.category_id;
  const kind: CategoryKind =
    DEFAULT_CATEGORIES.find((c) => c.name === name)?.kind ?? (amount !== undefined && amount > 0 ? "income" : "expense");
  return categoryId(db, FALLBACK_CATEGORY[kind]);
}
