import "server-only";
import {
  Configuration,
  CountryCode,
  PlaidApi,
  PlaidEnvironments,
  Products,
  type AccountBase,
  type Transaction as PlaidTxn,
} from "plaid/legacy";
import { getDb, categoryId } from "./db";
import { decrypt, encrypt } from "./crypto";
import { insertTransactions, snapshotBalances, type IncomingTxn } from "./ingest";
import { today } from "./format";
import { DETAILS_KEEPING_AMAZON } from "./amazon";

export function plaidConfigured() {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

let client: PlaidApi | null = null;
function plaid() {
  if (!plaidConfigured()) throw new Error("Plaid keys are not set. Add PLAID_CLIENT_ID and PLAID_SECRET to .env.local.");
  if (!client) {
    const env = (process.env.PLAID_ENV || "sandbox") as keyof typeof PlaidEnvironments;
    client = new PlaidApi(
      new Configuration({
        basePath: PlaidEnvironments[env],
        baseOptions: {
          headers: { "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID!, "PLAID-SECRET": process.env.PLAID_SECRET! },
        },
      }),
    );
  }
  return client;
}

const list = (v: string | undefined, fallback: string) =>
  (v || fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export async function createLinkToken(updateItemId?: number) {
  const db = getDb();
  const base = {
    user: { client_user_id: "local-user" },
    client_name: "Ledgerly",
    language: "en",
    country_codes: list(process.env.PLAID_COUNTRY_CODES, "US") as CountryCode[],
  };
  if (updateItemId) {
    // Re-authenticate a connection whose login expired.
    const item = db.prepare("SELECT access_token FROM plaid_items WHERE id = ?").get(updateItemId) as { access_token: string };
    const res = await plaid().linkTokenCreate({ ...base, access_token: decrypt(item.access_token) });
    return res.data.link_token;
  }
  const res = await plaid().linkTokenCreate({
    ...base,
    products: list(process.env.PLAID_PRODUCTS, "transactions") as Products[],
    optional_products: list(process.env.PLAID_OPTIONAL_PRODUCTS, "investments,liabilities") as Products[],
    transactions: { days_requested: 730 },
  });
  return res.data.link_token;
}

export async function exchangePublicToken(publicToken: string) {
  const db = getDb();
  const { data } = await plaid().itemPublicTokenExchange({ public_token: publicToken });
  let institutionId: string | null = null;
  let institutionName: string | null = null;
  try {
    const item = await plaid().itemGet({ access_token: data.access_token });
    institutionId = item.data.item.institution_id ?? null;
    if (institutionId) {
      const inst = await plaid().institutionsGetById({
        institution_id: institutionId,
        country_codes: list(process.env.PLAID_COUNTRY_CODES, "US") as CountryCode[],
      });
      institutionName = inst.data.institution.name;
    }
  } catch {
    /* institution name is cosmetic */
  }
  const row = db
    .prepare(
      `INSERT INTO plaid_items (item_id, access_token, institution_id, institution_name) VALUES (?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET access_token = excluded.access_token RETURNING id`,
    )
    .get(data.item_id, encrypt(data.access_token), institutionId, institutionName) as { id: number };
  await syncItem(row.id);
  return row.id;
}

function mapAccountType(a: AccountBase): string {
  const sub = (a.subtype ?? "").toLowerCase();
  if (sub === "paypal" || sub.includes("venmo") || sub === "prepaid" || sub === "cash management") return sub === "cash management" ? "cash" : "wallet";
  switch (a.type) {
    case "depository":
      return "cash";
    case "credit":
      return "credit";
    case "investment":
    case "brokerage" as string:
      return "investment";
    case "loan":
      return "loan";
    default:
      return "other";
  }
}

/** Plaid personal_finance_category -> our categories. */
const PFC: Record<string, string> = {
  INCOME_WAGES: "Paycheck",
  INCOME_DIVIDENDS: "Dividends",
  INCOME_INTEREST_EARNED: "Interest",
  INCOME_TAX_REFUND: "Refunds",
  INCOME_OTHER_INCOME: "Other Income",
  TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS: "Investing",
  TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS: "Investing",
  LOAN_PAYMENTS_CREDIT_CARD_PAYMENT: "Credit Card Payment",
  FOOD_AND_DRINK_GROCERIES: "Groceries",
  FOOD_AND_DRINK_COFFEE: "Coffee",
  FOOD_AND_DRINK_RESTAURANT: "Restaurants",
  FOOD_AND_DRINK_FAST_FOOD: "Restaurants",
  RENT_AND_UTILITIES_RENT: "Rent",
  RENT_AND_UTILITIES_GAS_AND_ELECTRICITY: "Utilities",
  RENT_AND_UTILITIES_WATER: "Utilities",
  RENT_AND_UTILITIES_INTERNET_AND_CABLE: "Internet & Phone",
  RENT_AND_UTILITIES_TELEPHONE: "Internet & Phone",
  TRANSPORTATION_GAS: "Gas",
  TRANSPORTATION_TAXIS_AND_RIDE_SHARES: "Rideshare",
  TRANSPORTATION_PUBLIC_TRANSIT: "Public Transit",
  TRANSPORTATION_PARKING: "Parking",
  GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES: "Clothing",
  GENERAL_MERCHANDISE_ELECTRONICS: "Electronics",
  MEDICAL_PHARMACIES_AND_SUPPLEMENTS: "Medical",
  PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS: "Health & Fitness",
  GENERAL_SERVICES_INSURANCE: "Insurance",
  GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT: "Taxes",
  GOVERNMENT_AND_NON_PROFIT_DONATIONS: "Gifts & Donations",
};
const PFC_PRIMARY: Record<string, string> = {
  INCOME: "Other Income",
  TRANSFER_IN: "Transfer",
  TRANSFER_OUT: "Transfer",
  LOAN_PAYMENTS: "Credit Card Payment",
  BANK_FEES: "Fees",
  ENTERTAINMENT: "Entertainment",
  FOOD_AND_DRINK: "Restaurants",
  GENERAL_MERCHANDISE: "Shopping",
  MEDICAL: "Medical",
  PERSONAL_CARE: "Personal Care",
  TRAVEL: "Travel",
  RENT_AND_UTILITIES: "Utilities",
  TRANSPORTATION: "Gas",
};

/** Venmo, PayPal, Cash App: money to or from a person here is spending or income, not moving your own money. */
export const isPeerApp = (institution: string | null | undefined) => /venmo|paypal|cash app/i.test(institution ?? "");

function toIncoming(t: PlaidTxn, peerApp = false): IncomingTxn {
  const pfc = t.personal_finance_category;
  let category = pfc ? PFC[pfc.detailed] ?? PFC_PRIMARY[pfc.primary] : undefined;
  // Plaid calls every Venmo payment a "transfer". Paying a friend for dinner is spending, and their
  // payment to you is a payback or income: let your rules (or "needs a tag") decide instead.
  // Cash-outs to your bank are still caught by your hide rules.
  if (peerApp && category === "Transfer") category = t.amount > 0 ? "Uncategorized" : "Other Income";
  // Venmo/Zelle money from a person is likely a reimbursement or a gift, not "income";
  // leave it uncategorized-ish so the reimbursement matcher can claim it.
  if (category === "Transfer" && t.amount < 0 && /venmo|zelle|cash app|paypal/i.test(t.name)) category = "Other Income";
  return {
    externalId: t.transaction_id,
    date: t.authorized_date && t.pending ? t.authorized_date : t.date,
    name: t.name,
    merchant: t.merchant_name ?? undefined,
    amount: -t.amount, // Plaid: positive = money out
    pending: t.pending,
    category,
    details: plaidDetails(t),
  };
}

/** What Plaid tells us about a transaction beyond the basics, for "What the bank says". Empty fields are dropped. */
export function plaidDetails(t: PlaidTxn): string {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const a = v.map(strip).filter((x) => x !== undefined);
      return a.length ? a : undefined;
    }
    if (v && typeof v === "object") {
      const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x)]).filter(([, x]) => x !== undefined));
      return Object.keys(o).length ? o : undefined;
    }
    return v === null || v === "" ? undefined : v;
  };
  const { account_id: _a, transaction_id: _t, category: _c, category_id: _ci, personal_finance_category_icon_url: _i, ...rest } = t as PlaidTxn & {
    personal_finance_category_icon_url?: string;
  };
  return JSON.stringify(strip(rest) ?? {});
}

export async function syncItem(itemDbId: number) {
  const db = getDb();
  const item = db.prepare("SELECT * FROM plaid_items WHERE id = ?").get(itemDbId) as {
    id: number;
    access_token: string;
    cursor: string | null;
    institution_name: string | null;
  };
  const accessToken = decrypt(item.access_token);

  try {
    // 1. Accounts & balances
    const accts = await plaid().accountsGet({ access_token: accessToken });
    const upsert = db.prepare(
      `INSERT INTO accounts (plaid_item_id, external_id, name, institution, type, subtype, mask, balance, available_balance, credit_limit, currency, source)
       VALUES (@item, @ext, @name, @inst, @type, @subtype, @mask, @bal, @avail, @limit, @cur, 'plaid')
       ON CONFLICT(external_id) DO UPDATE SET balance = excluded.balance, available_balance = excluded.available_balance,
         credit_limit = excluded.credit_limit, updated_at = datetime('now')`,
    );
    for (const a of accts.data.accounts) {
      upsert.run({
        item: item.id,
        ext: a.account_id,
        name: a.name,
        inst: item.institution_name ?? "Bank",
        type: mapAccountType(a),
        subtype: a.subtype ?? null,
        mask: a.mask ?? null,
        bal: a.balances.current ?? a.balances.available ?? 0,
        avail: a.balances.available ?? null,
        limit: a.balances.limit ?? null,
        cur: a.balances.iso_currency_code ?? "USD",
      });
    }
    const acctId = (ext: string) =>
      (db.prepare("SELECT id FROM accounts WHERE external_id = ?").get(ext) as { id: number } | undefined)?.id;
    const peer = isPeerApp(item.institution_name);

    // 2. Transactions (incremental via cursor)
    let cursor = item.cursor ?? undefined;
    for (let page = 0; page < 50; page++) {
      const { data } = await plaid().transactionsSync({
        access_token: accessToken,
        cursor,
        count: 500,
        options: { include_original_description: true },
      });
      const byAccount = new Map<number, IncomingTxn[]>();
      const upd = db.prepare(`UPDATE transactions SET date = ?, name = ?, amount = ?, pending = ?, details = ${DETAILS_KEEPING_AMAZON} WHERE external_id = ?`);
      for (const t of data.added) {
        const id = acctId(t.account_id);
        if (!id) continue;
        // A pending charge just posted: keep the user's work (category, notes, reimbursements)
        // by turning the pending row into the posted one, with the final amount (tips!).
        if (t.pending_transaction_id && carryOverPending(t.pending_transaction_id, t.transaction_id)) {
          const x = toIncoming(t);
          upd.run(x.date, x.name, x.amount, 0, x.details ?? null, x.details ?? null, t.transaction_id);
          continue;
        }
        byAccount.set(id, [...(byAccount.get(id) ?? []), toIncoming(t, peer)]);
      }
      for (const [id, txns] of byAccount) insertTransactions(db, id, txns);
      for (const t of data.modified) {
        const x = toIncoming(t);
        upd.run(x.date, x.name, x.amount, x.pending ? 1 : 0, x.details ?? null, x.details ?? null, t.transaction_id);
      }
      const del = db.prepare("DELETE FROM transactions WHERE external_id = ?");
      for (const r of data.removed) if (r.transaction_id) del.run(r.transaction_id);
      cursor = data.next_cursor;
      db.prepare("UPDATE plaid_items SET cursor = ? WHERE id = ?").run(cursor, item.id);
      if (!data.has_more) break;
    }

    // 3. Investments (if the institution supports it)
    try {
      const inv = await plaid().investmentsHoldingsGet({ access_token: accessToken });
      const upSec = db.prepare(
        `INSERT INTO securities (external_id, ticker, name, type, price, price_date) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(external_id) DO UPDATE SET price = excluded.price, price_date = excluded.price_date RETURNING id`,
      );
      const secIds = new Map<string, number>();
      for (const s of inv.data.securities) {
        const r = upSec.get(s.security_id, s.ticker_symbol ?? null, s.name ?? s.ticker_symbol ?? "Security", s.type ?? "equity", s.close_price ?? null, s.close_price_as_of ?? null) as { id: number };
        secIds.set(s.security_id, r.id);
      }
      const upHold = db.prepare(
        `INSERT INTO holdings (account_id, security_id, quantity, cost_basis, value) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id, security_id) DO UPDATE SET quantity = excluded.quantity, cost_basis = excluded.cost_basis, value = excluded.value`,
      );
      for (const h of inv.data.holdings) {
        const a = acctId(h.account_id);
        const s = secIds.get(h.security_id);
        if (a && s) upHold.run(a, s, h.quantity, h.cost_basis ?? null, h.institution_value);
      }
    } catch {
      /* product not enabled for this item */
    }

    snapshotBalances(db, today());
    db.prepare("UPDATE plaid_items SET last_synced_at = datetime('now'), error = NULL WHERE id = ?").run(item.id);
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error_code?: string; error_message?: string } }; message?: string };
    const msg = err.response?.data?.error_code ?? err.message ?? "Sync failed";
    db.prepare("UPDATE plaid_items SET error = ? WHERE id = ?").run(msg, item.id);
    throw e;
  }
}

function carryOverPending(pendingExtId: string, postedExtId: string) {
  const db = getDb();
  const old = db.prepare("SELECT id FROM transactions WHERE external_id = ?").get(pendingExtId) as { id: number } | undefined;
  if (!old) return false;
  // Plaid also sends "removed" for the pending id, which then matches nothing.
  db.prepare("UPDATE transactions SET external_id = ?, pending = 0 WHERE id = ?").run(postedExtId, old.id);
  return true;
}

/**
 * Fill in "What the bank says" for transactions synced before the app kept those details.
 * Reads your full history from Plaid again but only updates details: nothing is added or retagged,
 * and the sync position is left alone.
 */
export async function backfillDetails(): Promise<{ updated: number; errors: string[] }> {
  const db = getDb();
  const items = db.prepare("SELECT id, access_token, institution_name FROM plaid_items").all() as { id: number; access_token: string; institution_name: string | null }[];
  const set = db.prepare(`UPDATE transactions SET details = ${DETAILS_KEEPING_AMAZON} WHERE external_id = ?`);
  let updated = 0;
  const errors: string[] = [];
  for (const item of items) {
    try {
      const accessToken = decrypt(item.access_token);
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const { data } = await plaid().transactionsSync({ access_token: accessToken, cursor, count: 500, options: { include_original_description: true } });
        db.transaction(() => {
          for (const t of [...data.added, ...data.modified]) updated += Number(set.run(plaidDetails(t), plaidDetails(t), t.transaction_id).changes);
        })();
        cursor = data.next_cursor;
        if (!data.has_more) break;
      }
    } catch (e) {
      errors.push(`${item.institution_name ?? "Bank"}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { updated, errors };
}

export async function syncAll() {
  const db = getDb();
  const items = db.prepare("SELECT id FROM plaid_items").all() as { id: number }[];
  const errors: string[] = [];
  for (const i of items) {
    try {
      await syncItem(i.id);
    } catch (e) {
      errors.push(String((e as Error).message));
    }
  }
  return { items: items.length, errors };
}

export async function removeItem(itemDbId: number) {
  const db = getDb();
  const item = db.prepare("SELECT access_token FROM plaid_items WHERE id = ?").get(itemDbId) as { access_token: string } | undefined;
  if (!item) return;
  try {
    await plaid().itemRemove({ access_token: decrypt(item.access_token) });
  } finally {
    db.prepare("DELETE FROM plaid_items WHERE id = ?").run(itemDbId);
  }
}

export { categoryId };
