export type CategoryKind = "income" | "expense" | "transfer" | "reimbursement" | "investing";

export const DEFAULT_CATEGORIES: { name: string; group: string; icon: string; kind: CategoryKind }[] = [
  // Income
  { name: "Paycheck", group: "Income", icon: "💼", kind: "income" },
  { name: "Side Income", group: "Income", icon: "🧾", kind: "income" },
  { name: "Interest", group: "Income", icon: "🏦", kind: "income" },
  { name: "Dividends", group: "Income", icon: "📈", kind: "income" },
  { name: "Refunds", group: "Income", icon: "↩️", kind: "income" },
  { name: "Other Income", group: "Income", icon: "💰", kind: "income" },
  // Paid back by friends: never counted as income, offsets spending instead
  { name: "Reimbursement", group: "Reimbursements", icon: "🤝", kind: "reimbursement" },
  // Food
  { name: "Groceries", group: "Food & Dining", icon: "🛒", kind: "expense" },
  { name: "Restaurants", group: "Food & Dining", icon: "🍽️", kind: "expense" },
  { name: "Coffee", group: "Food & Dining", icon: "☕", kind: "expense" },
  { name: "Food Delivery", group: "Food & Dining", icon: "🛵", kind: "expense" },
  // Housing & bills
  { name: "Rent", group: "Housing", icon: "🏠", kind: "expense" },
  { name: "Utilities", group: "Bills & Utilities", icon: "💡", kind: "expense" },
  { name: "Internet & Phone", group: "Bills & Utilities", icon: "📶", kind: "expense" },
  { name: "Subscriptions", group: "Bills & Utilities", icon: "🔁", kind: "expense" },
  { name: "Insurance", group: "Bills & Utilities", icon: "🛡️", kind: "expense" },
  // Transportation
  { name: "Gas", group: "Transportation", icon: "⛽", kind: "expense" },
  { name: "Rideshare", group: "Transportation", icon: "🚕", kind: "expense" },
  { name: "Public Transit", group: "Transportation", icon: "🚇", kind: "expense" },
  { name: "Parking", group: "Transportation", icon: "🅿️", kind: "expense" },
  // Lifestyle
  { name: "Shopping", group: "Shopping", icon: "🛍️", kind: "expense" },
  { name: "Clothing", group: "Shopping", icon: "👕", kind: "expense" },
  { name: "Electronics", group: "Shopping", icon: "💻", kind: "expense" },
  { name: "Entertainment", group: "Entertainment", icon: "🎟️", kind: "expense" },
  { name: "Travel", group: "Travel", icon: "✈️", kind: "expense" },
  { name: "Health & Fitness", group: "Health", icon: "🏋️", kind: "expense" },
  { name: "Medical", group: "Health", icon: "🩺", kind: "expense" },
  { name: "Personal Care", group: "Personal", icon: "💇", kind: "expense" },
  { name: "Education", group: "Personal", icon: "📚", kind: "expense" },
  { name: "Gifts & Donations", group: "Personal", icon: "🎁", kind: "expense" },
  { name: "Fees", group: "Personal", icon: "⚠️", kind: "expense" },
  { name: "Taxes", group: "Personal", icon: "🏛️", kind: "expense" },
  { name: "Uncategorized", group: "Other", icon: "❔", kind: "expense" },
  // Movement between your own accounts: excluded from cash flow
  { name: "Transfer", group: "Transfers", icon: "🔄", kind: "transfer" },
  { name: "Credit Card Payment", group: "Transfers", icon: "💳", kind: "transfer" },
  // Money moved into (or back out of) investments: not spending, shown on its own
  { name: "Investing", group: "Investing", icon: "📈", kind: "investing" },
];

/**
 * Tags the app itself relies on (fallbacks for imports, friend paybacks, transfers).
 * They can get a new icon or group, but can't be renamed or deleted.
 */
export const PROTECTED_CATEGORIES = ["Uncategorized", "Other Income", "Reimbursement", "Transfer", "Credit Card Payment", "Investing"];

/** Where a transaction goes when the tag it would get no longer exists. */
export const FALLBACK_CATEGORY: Record<CategoryKind, string> = {
  expense: "Uncategorized",
  income: "Other Income",
  reimbursement: "Reimbursement",
  transfer: "Transfer",
  investing: "Investing",
};

/** Built-in keyword guesses, applied after the user's own rules. Lowercase "contains". */
const KEYWORDS: [string[], string][] = [
  [["payroll", "direct dep", "salary", "adp", "gusto"], "Paycheck"],
  [["interest paid", "interest earned", "int earned"], "Interest"],
  [["dividend"], "Dividends"],
  [["payment thank you", "autopay", "card payment", "crd pmt", "epay"], "Credit Card Payment"],
  [["transfer", "xfer", "zelle to", "to savings", "from savings"], "Transfer"],
  [["trader joe", "whole foods", "safeway", "ralphs", "vons", "costco", "kroger", "aldi", "sprouts", "grocery"], "Groceries"],
  [["starbucks", "coffee", "blue bottle", "philz", "peet"], "Coffee"],
  [["doordash", "uber eats", "ubereats", "grubhub", "postmates", "caviar"], "Food Delivery"],
  [["chipotle", "sweetgreen", "restaurant", "pizza", "sushi", "taco", "ramen", "grill", "kitchen", "cafe", "bbq", "in-n-out", "mcdonald", "cava"], "Restaurants"],
  [["uber", "lyft"], "Rideshare"],
  [["shell", "chevron", "arco", "exxon", "76 ", "mobil"], "Gas"],
  [["metro", "tap card", "bart", "clipper"], "Public Transit"],
  [["parking", "parkmobile", "spothero"], "Parking"],
  [["rent", "apartments", "property mgmt"], "Rent"],
  [["edison", "pg&e", "dwp", "water", "electric", "gas co"], "Utilities"],
  [["verizon", "at&t", "t-mobile", "comcast", "xfinity", "spectrum", "mint mobile"], "Internet & Phone"],
  [["netflix", "spotify", "hulu", "disney+", "youtube premium", "apple.com/bill", "icloud", "chatgpt", "claude.ai", "patreon", "max.com", "amazon prime"], "Subscriptions"],
  [["geico", "state farm", "progressive", "lemonade", "allstate"], "Insurance"],
  [["amazon", "target", "walmart", "etsy", "ebay"], "Shopping"],
  [["uniqlo", "nike", "zara", "h&m", "lululemon"], "Clothing"],
  [["best buy", "apple store", "b&h"], "Electronics"],
  [["amc", "ticketmaster", "steam", "playstation", "cinema", "eventbrite"], "Entertainment"],
  [["airbnb", "delta", "united", "southwest", "american air", "hotel", "marriott", "hilton", "expedia"], "Travel"],
  [["gym", "equinox", "24 hour", "planet fitness", "classpass", "peloton"], "Health & Fitness"],
  [["cvs", "walgreens", "pharmacy", "medical", "dental", "kaiser"], "Medical"],
  [["fee", "overdraft"], "Fees"],
];

export function guessCategory(text: string, amount: number): string {
  const t = text.toLowerCase();
  for (const [words, cat] of KEYWORDS) {
    if (words.some((w) => t.includes(w))) {
      // A "refund" from a store is income-like; an incoming payroll is income; don't call an inflow "Shopping".
      if (amount > 0 && !["Paycheck", "Interest", "Dividends", "Transfer", "Credit Card Payment"].includes(cat)) {
        return "Refunds";
      }
      return cat;
    }
  }
  return amount > 0 ? "Other Income" : "Uncategorized";
}

/** Turns "SQ *BLUE BOTTLE COFFEE 0423 LOS ANGELES CA" into "Blue Bottle Coffee". */
export function cleanMerchant(raw: string): string {
  let s = raw
    .replace(/^(sq \*|tst\* |sp \*|pp\*|paypal \*|pos |ach |debit |purchase )/i, "")
    .replace(/\s+#?\d{3,}.*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (s === s.toUpperCase()) {
    s = s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return s || raw;
}
