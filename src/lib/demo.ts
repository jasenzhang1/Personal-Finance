/**
 * Realistic demo data so the app is explorable before any real account is linked.
 * Everything is marked source='demo' and can be removed in one click from Accounts.
 */
import type Database from "better-sqlite3";
import { categoryId } from "./db";
import { addDays } from "./recurring";
import { snapshotBalances } from "./ingest";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

export function clearDemo(db: Database.Database) {
  db.transaction(() => {
    db.prepare("DELETE FROM accounts WHERE source = 'demo'").run();
    db.prepare("DELETE FROM people WHERE id NOT IN (SELECT person_id FROM reimbursements)").run();
    db.prepare("DELETE FROM securities WHERE id NOT IN (SELECT security_id FROM holdings)").run();
  })();
}

export function seedDemo(db: Database.Database, todayStr: string) {
  clearDemo(db);
  const r = rng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const between = (a: number, b: number) => round(a + r() * (b - a));
  const cat = (n: string) => categoryId(db, n);

  const mkAccount = db.prepare(
    `INSERT INTO accounts (name, institution, type, subtype, mask, balance, available_balance, credit_limit, source, external_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'demo', ?) RETURNING id`,
  );
  const acct = (name: string, inst: string, type: string, subtype: string, mask: string, bal: number, limit: number | null = null) =>
    (mkAccount.get(name, inst, type, subtype, mask, bal, type === "credit" ? (limit ?? 0) - bal : bal, limit, `demo-${inst}-${mask}`) as { id: number }).id;

  const start = addDays(todayStr, -215);
  let n = 0;
  const txns: { account: number; date: string; name: string; merchant: string; amount: number; category: string; notes?: string; pending?: number }[] = [];
  const add = (account: number, date: string, name: string, merchant: string, amount: number, category: string, notes?: string) => {
    if (date > todayStr || date < start) return -1;
    txns.push({ account, date, name, merchant, amount: round(amount), category, notes, pending: date >= addDays(todayStr, -1) ? 1 : 0 });
    return txns.length - 1;
  };

  let result: Record<string, number> = {};
  db.transaction(() => {
    const checking = acct("SoFi Checking", "SoFi", "cash", "checking", "4821", 6412.37);
    const savings = acct("SoFi Savings · Vaults", "SoFi", "cash", "savings", "9930", 18250.11);
    const bofa = acct("Customized Cash Rewards", "Bank of America", "credit", "credit card", "0457", 1284.62, 8000);
    const venmo = acct("Venmo", "Venmo", "wallet", "venmo", "jz", 86.5);
    const paypal = acct("PayPal Balance", "PayPal", "wallet", "paypal", "pp", 42.18);
    const roth = acct("Roth IRA", "Fidelity", "investment", "roth", "7712", 0);
    const brokerage = acct("Individual Brokerage", "Robinhood", "investment", "brokerage", "3305", 0);
    const cardOwed = () => -txns.filter((t) => t.account === bofa).reduce((s, t) => s + t.amount, 0);
    const loan = acct("Federal Student Loan", "Nelnet", "loan", "student", "1188", 11420.55);
    result = { checking, savings, bofa, venmo, paypal, roth, brokerage, loan };

    // ---- people
    const person = db.prepare("INSERT INTO people (name, aliases) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET aliases = excluded.aliases RETURNING id");
    const people = {
      alex: (person.get("Alex Chen", "alexc,@alex-chen-22") as { id: number }).id,
      maya: (person.get("Maya Patel", "maya,@mayap") as { id: number }).id,
      jordan: (person.get("Jordan Lee", "jordo,@jordan-lee") as { id: number }).id,
      sam: (person.get("Sam Rivera", "sammy,@samrivera") as { id: number }).id,
    };

    // ---- recurring life
    const restaurants = ["Sugarfish", "Tsujita LA Artisan Noodle", "In-N-Out Burger", "Chipotle", "Sweetgreen", "Cava", "Lotus Thai Kitchen", "Gogi BBQ", "Pizzana"];
    const coffee = ["Blue Bottle Coffee", "Starbucks", "Philz Coffee", "Alfred Coffee"];
    const shopping = ["Amazon", "Target", "Uniqlo", "Trader Joe's"];
    const claimsToMake: { idx: number; who: number[]; share: number; note?: string; paid: "yes" | "partial" | "no" | "unmatched" | "forgiven"; payDelay: number }[] = [];

    for (let d = start; d <= todayStr; d = addDays(d, 1)) {
      const dt = new Date(d + "T00:00:00Z");
      const dom = dt.getUTCDate();
      const dow = dt.getUTCDay();
      const daysAgo = Math.round((Date.parse(todayStr) - Date.parse(d)) / 86_400_000);

      // Paycheck every other Friday
      if (dow === 5 && Math.floor(daysAgo / 7) % 2 === 0) add(checking, d, "ACME ROBOTICS PAYROLL DIRECT DEP", "Acme Robotics", 2186.42, "Paycheck");
      if (dom === 1) {
        add(checking, d, "WESTWOOD VILLAGE APTS RENT", "Westwood Village Apartments", -1450, "Rent");
        add(checking, d, "TRANSFER TO SAVINGS VAULT", "Transfer to Savings", -500, "Transfer");
        add(savings, d, "TRANSFER FROM CHECKING", "Transfer from Checking", 500, "Transfer");
      }
      if (dom === 3) {
        add(checking, d, "FIDELITY ROTH IRA CONTRIB", "Fidelity", -500, "Investment Contribution");
      }
      if (dom === 28) add(savings, d, "INTEREST EARNED", "SoFi", round(18000 * 0.038 / 12 + r() * 4), "Interest");
      if (dom === 8) add(checking, d, "LADWP UTILITY PAYMENT", "LADWP", -between(48, 96), "Utilities");
      if (dom === 12) add(checking, d, "SPECTRUM INTERNET", "Spectrum", -65, "Internet & Phone");
      if (dom === 15) add(bofa, d, "MINT MOBILE", "Mint Mobile", -30, "Internet & Phone");
      if (dom === 6) add(bofa, d, "SPOTIFY USA", "Spotify", -11.99, "Subscriptions");
      // Netflix raised their price three months ago
      if (dom === 18) add(bofa, d, "NETFLIX.COM", "Netflix", daysAgo > 95 ? -15.49 : -17.99, "Subscriptions");
      if (dom === 21) add(bofa, d, "CLAUDE.AI SUBSCRIPTION", "Claude", -20, "Subscriptions");
      if (dom === 2) add(bofa, d, "APPLE.COM/BILL ICLOUD", "iCloud+", -2.99, "Subscriptions");
      if (dom === 10) add(bofa, d, "PLANET FITNESS", "Planet Fitness", -24.99, "Health & Fitness");
      if (dom === 25) add(checking, d, "NELNET STUDENT LOAN", "Nelnet", -185, "Transfer");
      if (dom === 26) add(bofa, d, "GEICO AUTO", "GEICO", -98.4, "Insurance");

      // Credit card paid in full on the 20th
      if (dom === 20 && cardOwed() > 0) {
        const bill = round(cardOwed());
        add(checking, d, "BANK OF AMERICA CREDIT CARD PAYMENT", "Bank of America", -bill, "Credit Card Payment");
        add(bofa, d, "PAYMENT - THANK YOU", "Payment", bill, "Credit Card Payment");
      }

      // Day-to-day spending
      if (dow === 0 || (dow === 3 && r() < 0.4)) add(bofa, d, "TRADER JOE'S #022", "Trader Joe's", -between(32, 96), "Groceries");
      if (r() < 0.28) {
        const c = pick(coffee);
        add(bofa, d, `SQ *${c.toUpperCase()}`, c, -between(4.5, 8.75), "Coffee");
      }
      if (r() < 0.22) {
        const place = pick(restaurants);
        const big = r() < 0.35;
        const idx = add(bofa, d, place.toUpperCase(), place, -(big ? between(84, 168) : between(12, 38)), "Restaurants");
        // Splitting the bill: you put it on your card, friends Venmo you
        if (big && idx >= 0) {
          const who = r() < 0.5 ? [people.alex, people.maya] : [pick([people.alex, people.maya, people.jordan, people.sam])];
          const paid = daysAgo > 40 ? (r() < 0.12 ? "partial" : "yes") : daysAgo > 12 ? (r() < 0.5 ? "unmatched" : "no") : "no";
          claimsToMake.push({ idx, who, share: 1 / (who.length + 1), paid, payDelay: Math.floor(1 + r() * 6) });
        }
      }
      if (r() < 0.07) add(bofa, d, "DOORDASH", "DoorDash", -between(22, 45), "Food Delivery");
      if (r() < 0.1) add(bofa, d, pick(["UBER TRIP", "LYFT RIDE"]), pick(["Uber", "Lyft"]), -between(9, 31), "Rideshare");
      if (r() < 0.07) add(bofa, d, "CHEVRON 0091", "Chevron", -between(38, 62), "Gas");
      if (r() < 0.09) {
        const s = pick(shopping.slice(0, 3));
        add(bofa, d, s.toUpperCase(), s, -between(14, 89), s === "Uniqlo" ? "Clothing" : "Shopping");
      }
      if (r() < 0.025) add(paypal, d, "PAYPAL *ETSY", "Etsy", -between(18, 45), "Shopping");
      if (r() < 0.02) add(bofa, d, "AMC THEATRES", "AMC Theatres", -between(16, 34), "Entertainment");

      // Tutoring side gig paid via Venmo
      if (dow === 6 && Math.floor(daysAgo / 7) % 3 === 0) add(venmo, d, "Venmo from Priya Shah", "Priya Shah", 120, "Side Income", "SAT tutoring 📚");
      if (dom === 22 && dt.getUTCMonth() % 3 === 0) add(brokerage, d, "DIVIDEND VTI", "Vanguard Total Stock Mkt", between(18, 34), "Dividends");
    }

    // A one-off group trip: Airbnb you fronted for three friends
    const tripDate = addDays(todayStr, -63);
    const trip = add(bofa, tripDate, "AIRBNB * HMQ2K", "Airbnb", -864, "Travel");
    claimsToMake.push({ idx: trip, who: [people.alex, people.jordan, people.sam], share: 0.25, paid: "yes", payDelay: 3, note: "Big Bear cabin" });
    // Concert tickets for Sam, who still hasn't paid
    const tix = add(bofa, addDays(todayStr, -24), "TICKETMASTER", "Ticketmaster", -178.5, "Entertainment");
    claimsToMake.push({ idx: tix, who: [people.sam], share: 0.5, paid: "no", payDelay: 0, note: "Khruangbin tickets" });
    // Costco run with roommate, half is Jordan's
    const costco = add(bofa, addDays(todayStr, -9), "COSTCO WHSE #0479", "Costco", -212.36, "Groceries");
    claimsToMake.push({ idx: costco, who: [people.jordan], share: 0.5, paid: "unmatched", payDelay: 2, note: "apartment supplies" });
    // A small one you let go
    const boba = add(bofa, addDays(todayStr, -50), "SQ *BOBA GUYS", "Boba Guys", -14.5, "Coffee");
    claimsToMake.push({ idx: boba, who: [people.maya], share: 0.5, paid: "forgiven", payDelay: 0 });

    // ---- write transactions
    const ins = db.prepare(
      `INSERT INTO transactions (account_id, external_id, date, name, merchant, amount, category_id, pending, notes, reviewed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    );
    const ids = txns.map((t) => {
      n++;
      return (ins.get(t.account, `demo-${n}`, t.date, t.name, t.merchant, t.amount, cat(t.category), t.pending ?? 0, t.notes ?? null, t.date < addDays(todayStr, -14) ? 1 : 0) as { id: number }).id;
    });

    // ---- reimbursements + matching Venmo paybacks
    const mkClaim = db.prepare("INSERT INTO reimbursements (expense_txn_id, person_id, amount, note, status, closed_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id");
    const mkMatch = db.prepare("INSERT INTO reimbursement_matches (reimbursement_id, payment_txn_id, amount) VALUES (?, ?, ?)");
    const names = db.prepare("SELECT name FROM people WHERE id = ?");
    const emojis: Record<string, string> = { Restaurants: "🍽️", Travel: "🏔️", Groceries: "🛒", Entertainment: "🎶", Coffee: "🧋" };
    for (const c of claimsToMake) {
      if (c.idx < 0) continue;
      const t = txns[c.idx];
      for (const who of c.who) {
        const amount = round(-t.amount * c.share);
        const status = c.paid === "forgiven" ? "forgiven" : "open";
        const claimId = (mkClaim.get(ids[c.idx], who, amount, c.note ?? null, status, status === "forgiven" ? todayStr : null) as { id: number }).id;
        if (c.paid === "no" || c.paid === "forgiven") continue;
        const payDate = addDays(t.date, c.payDelay + Math.floor(r() * 3));
        if (payDate > todayStr) continue;
        const who_name = (names.get(who) as { name: string }).name;
        const payAmount = c.paid === "partial" ? round(amount / 2) : amount;
        const note = `${c.note ?? t.merchant.toLowerCase()} ${emojis[t.category] ?? ""}`.trim();
        const payId = (ins.get(venmo, `demo-pay-${claimId}`, payDate, `Venmo from ${who_name}`, who_name, payAmount, cat(c.paid === "unmatched" ? "Other Income" : "Reimbursement"), 0, note, 1) as { id: number }).id;
        txns.push({ account: venmo, date: payDate, name: "", merchant: "", amount: payAmount, category: "Reimbursement" });
        if (c.paid !== "unmatched") mkMatch.run(claimId, payId, payAmount);
      }
    }

    // ---- investments
    const sec = db.prepare("INSERT INTO securities (external_id, ticker, name, type, price, price_date) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(external_id) DO UPDATE SET price = excluded.price RETURNING id");
    const hold = db.prepare("INSERT INTO holdings (account_id, security_id, quantity, cost_basis, value) VALUES (?, ?, ?, ?, ?)");
    const positions: [number, string, string, string, number, number, number][] = [
      // account, ticker, name, type, qty, price, avg cost
      [roth, "VTI", "Vanguard Total Stock Market ETF", "etf", 38.21, 318.42, 251.1],
      [roth, "VXUS", "Vanguard Total International Stock ETF", "etf", 61.5, 71.88, 60.25],
      [roth, "BND", "Vanguard Total Bond Market ETF", "fixed income", 28, 74.1, 72.6],
      [roth, "SPAXX", "Fidelity Government Money Market", "cash", 412.37, 1, 1],
      [brokerage, "AAPL", "Apple Inc.", "equity", 12, 252.3, 171.4],
      [brokerage, "NVDA", "NVIDIA Corp.", "equity", 15, 188.65, 96.2],
      [brokerage, "VTI", "Vanguard Total Stock Market ETF", "etf", 10.4, 318.42, 280.5],
      [brokerage, "BTC", "Bitcoin", "crypto", 0.0421, 96400, 61200],
      [brokerage, "USD", "Cash", "cash", 238.9, 1, 1],
    ];
    const totals = new Map<number, number>();
    for (const [a, ticker, name, type, qty, price, cost] of positions) {
      const id = (sec.get(`demo-${ticker}`, ticker, name, type, price, todayStr) as { id: number }).id;
      const value = round(qty * price);
      hold.run(a, id, qty, round(qty * cost), value);
      totals.set(a, (totals.get(a) ?? 0) + value);
    }
    for (const [a, v] of totals) db.prepare("UPDATE accounts SET balance = ?, available_balance = ? WHERE id = ?").run(round(v), round(v), a);

    // ---- Venmo cash-outs: sweep the balance to checking every month
    const venmoFlow = () => txns.filter((t) => t.account === venmo);
    for (let d = start; d <= todayStr; d = addDays(d, 1)) {
      if (!d.endsWith("-14")) continue;
      const bal = 40 + venmoFlow().filter((t) => t.date <= d).reduce((s, t) => s + t.amount, 0);
      if (bal < 60) continue;
      const amt = Math.floor(bal - 20);
      ins.get(venmo, `demo-vt-${d}`, d, "Venmo transfer to bank", "Venmo Transfer", -amt, cat("Transfer"), 0, null, 1);
      ins.get(checking, `demo-vc-${d}`, d, "VENMO CASHOUT", "Venmo Transfer", amt, cat("Transfer"), 0, null, 1);
      txns.push({ account: venmo, date: d, name: "", merchant: "", amount: -amt, category: "Transfer" });
      txns.push({ account: checking, date: d, name: "", merchant: "", amount: amt, category: "Transfer" });
    }

    // ---- balance history: cash-like accounts walk forward from opening balances
    const opening: Record<number, number> = { [checking]: 1980.55, [savings]: 14120, [bofa]: 0, [venmo]: 40, [paypal]: 165 };
    const snap = db.prepare("INSERT OR REPLACE INTO balance_snapshots (account_id, date, balance) VALUES (?, ?, ?)");
    for (const [idStr, open] of Object.entries(opening)) {
      const id = Number(idStr);
      const sign = id === bofa ? -1 : 1; // credit balance = amount owed
      const byDate = new Map<string, number>();
      for (const t of txns) if (t.account === id) byDate.set(t.date, (byDate.get(t.date) ?? 0) + t.amount);
      let bal = open;
      for (let d = start; d <= todayStr; d = addDays(d, 1)) {
        bal += sign * (byDate.get(d) ?? 0);
        snap.run(id, d, round(bal));
      }
      db.prepare("UPDATE accounts SET balance = ?, available_balance = ? WHERE id = ?").run(
        round(bal),
        id === bofa ? round(8000 - bal) : round(bal),
        id,
      );
    }
    // investments and the loan walk backwards from today's values
    for (const a of [roth, brokerage, loan]) {
      let bal = (db.prepare("SELECT balance FROM accounts WHERE id = ?").get(a) as { balance: number }).balance;
      for (let d = todayStr; d >= start; d = addDays(d, -1)) {
        snap.run(a, d, round(bal));
        if (a === loan) bal = d.endsWith("-25") ? bal + 185 - 38 : bal;
        else bal = bal / (1 + (r() - 0.47) * 0.016) - (a === roth && d.endsWith("-03") ? 500 : 0);
      }
    }
  })();
  snapshotBalances(db, todayStr);
  return result;
}
