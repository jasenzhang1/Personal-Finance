/**
 * Turning bank text into the name of the place: "TST*PIGYA" → "Pigya",
 * "CHECKCARD 0412 BLUE DOOR CAFE AUSTIN TX 2400…" → "Blue Door Cafe",
 * "ACME CORP DES:PAYROLL ID:… INDN:… PPD" → "Acme Corp".
 */

// Card processors and ordering apps that put their own code in front of the store's name.
const PROCESSORS = [
  "tst", "sq", "sp", "dd", "py", "eb", "uep", "fsp", "apf", "ehs", "snack", "pp", "paypal", "ppl",
  "tcktweb", "sunday", "clv", "clover", "toast", "gglpay", "google", "lyft", "ubr", "doordash",
  "grubhub", "gh", "pos", "sumup", "zettle", "izettle", "par", "bt", "ckw", "chk", "wpy", "spi",
  "mta", "lim", "sms", "bkg", "exc",
];

// Big brands whose bank text varies wildly: any of these words → the brand.
const BRANDS: [RegExp, string][] = [
  [/\bamazon\b|\bamzn\b/i, "Amazon"],
  [/\bdoordash\b/i, "DoorDash"],
  [/\buber\s*eats\b/i, "Uber Eats"],
  [/\buber\b/i, "Uber"],
  [/\blyft\b/i, "Lyft"],
  [/\bstarbucks\b/i, "Starbucks"],
  [/\bnetflix\b/i, "Netflix"],
  [/\bspotify\b/i, "Spotify"],
  [/\bapple\.com\b/i, "Apple"],
  [/\banthropic\b|\bclaude\.ai\b/i, "Anthropic"],
  [/\bopenai\b|\bchatgpt\b/i, "OpenAI"],
  [/\bgoogle\b/i, "Google"],
  [/^paypal\b/i, "PayPal"],
  [/^venmo\b/i, "Venmo"],
  [/\bcostco\b/i, "Costco"],
  [/\bwalmart\b|\bwal-mart\b/i, "Walmart"],
  [/\btarget\b/i, "Target"],
  [/\bcvs\b/i, "CVS"],
  [/\bwalgreens\b/i, "Walgreens"],
  [/\btrader joe/i, "Trader Joe's"],
  [/\bwhole ?foods\b|\bwfm\b/i, "Whole Foods"],
  [/\bmcdonald/i, "McDonald's"],
  [/\bchipotle\b/i, "Chipotle"],
];

// Short words that read better in capitals.
const ACRONYMS = new Set([
  "atm", "bbq", "cvs", "dmv", "llc", "nyc", "usa", "ucla", "usc", "ups", "usps", "amc", "bp", "kfc", "ihop",
  "nba", "nfl", "tv", "ii", "iii", "iv", "mta", "lirr", "nj", "sf", "dc", "uc", "ca", "gs", "xai",
]);
const SMALL = new Set(["and", "of", "the", "for", "at", "on", "in", "a", "an", "by", "to"]);

const US_STATES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";

/** "BLUE DOOR CAFE" → "Blue Door Cafe", keeping acronyms and mixed-case names alone. */
export function niceCase(s: string): string {
  const shouting = s === s.toUpperCase() || s === s.toLowerCase();
  return s
    .split(/(\s+|-|\/)/)
    .map((w, i) => {
      if (!/\p{L}/u.test(w)) return w;
      // A word typed with deliberate mixed case ("iPhone", "McDonald's") stays as is.
      if (!shouting && w !== w.toUpperCase() && w !== w.toLowerCase()) return w;
      const lower = w.toLowerCase();
      const bare = lower.replace(/[^a-z]/g, "");
      if (ACRONYMS.has(bare) && bare === lower) return w.toUpperCase();
      if (i > 0 && SMALL.has(lower)) return lower;
      // Short all-consonant words in shouted text are initials: "JB HIFI" → "JB Hifi".
      if (shouting && /^[bcdfghjklmnpqrstvwxz]{2,3}$/.test(lower) && !["mr", "dr", "st", "jr", "sr", "ln", "rd"].includes(lower)) return w.toUpperCase();
      if (!shouting) return w;
      return lower.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
    })
    .join("")
    .replace(/(\p{L})['’]S\b/gu, "$1's");
}

/** Does this still look like raw bank text rather than a name? */
export function looksRaw(m: string | null | undefined): boolean {
  if (!m) return true;
  return (
    /^[a-z0-9]{2,8}\s?\*/i.test(m) || // TST*, SQ *, DD *
    /\*\s?[a-z0-9]*\d[a-z0-9]{3,}/i.test(m) || // AMAZON MKTPL*2J4HA…
    /\bDES:|\bINDN:|\bCO ID:|\bPPD\b|\bCCD\b/i.test(m) ||
    /^(checkcard|purchase|pos|debit|recurring)\b/i.test(m) ||
    /\b(withdrwl|conf#|confirmation#)/i.test(m) ||
    /#\s?\d+/.test(m) ||
    /\d{5,}|\d{3}-\d{5,}/.test(m) ||
    /^(www\.)?[a-z0-9-]+\.(com|net|org|co|io)\b/i.test(m) ||
    /\bwww\.|\.com[a-z]{2}\b/i.test(m) ||
    peerMemo(m) != null
  );
}

/** The name of the place (or person) behind a line of bank text. */
export function cleanMerchant(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  if (!s) return raw;

  // Bank-to-bank (ACH): "ACME CORP DES:PAYROLL ID:123 INDN:… PPD" → "Acme Corp".
  const ach = s.match(/^(.+?)\s+DES:/i);
  if (ach) return niceCase(ach[1].trim());

  // Zelle: keep who it was from or to.
  const zelle = s.match(/^zelle (?:payment )?(from|to)\s+(.+?)(?:\s+for\b|;|\s+conf#|\s+on\s+\d|$)/i);
  if (zelle) return `Zelle ${zelle[1].toLowerCase()} ${niceCase(zelle[2].trim())}`;

  // Peer payments with a memo: `Sam Lee "pizza 🍕"` → "Sam Lee".
  const memo = s.match(/^([^"“*]{2,40}?)\s*["“]/);
  if (memo && !/\d{3,}/.test(memo[1])) return niceCase(memo[1].trim());

  // Cash machines and phone deposits.
  if (/\batm\b/i.test(s) && /withdr/i.test(s)) return "ATM withdrawal";
  if (/\bmobile\b.*\bdeposit\b/i.test(s)) return "Mobile deposit";

  // Card-purchase wrappers: "CHECKCARD 0412 …", "PURCHASE 1123 …", "POS DEBIT …".
  s = s.replace(/^(checkcard|purchase|pos debit|pos|debit card purchase|debit|recurring payment|recurring)\s+(\d{4}\s+)?/i, "");

  // Processor prefixes: "TST*PIGYA" → "PIGYA", "DD *DOORDASH NOODLEHUT" → "NOODLEHUT".
  for (let i = 0; i < 2; i++) {
    const p = s.match(/^([a-z0-9]{2,8})\s?\*\s?(.+)$/i);
    if (!p) break;
    const head = p[1].toLowerCase();
    const tail = p[2];
    if (PROCESSORS.includes(head)) {
      s = tail;
      if (head === "dd") s = s.replace(/^doordash\s+/i, "");
    } else if (/^[a-z0-9]*\d[a-z0-9]*$/i.test(tail.split(" ")[0]) && tail.split(" ")[0].length >= 5) {
      // "BRAND*ORDER123 …": the code after the star is an order number.
      s = p[1];
    } else break;
  }
  // "AMAZON MKTPL*2J4HA…" and similar: brand, then a star, then an order code.
  s = s.replace(/\s?\*\s?[a-z0-9]*\d[a-z0-9]*\b.*$/i, "");
  s = s.replace(/\s?\*\s?\d+.*$/, "");

  // Web addresses and phone numbers tacked on the end.
  s = s
    .replace(/\s+\S*(www\.|\.com|\.net|\.org|\.co\b|\.io\b|amzn\.)\S*.*$/i, "")
    .replace(/\s+\d{3}-\d{3,}.*$/, "")
    .replace(/\s+\d{3}-\d{3}-\d{4}.*$/, "");

  // Store numbers and everything after them: "GELSON'S MARKETS #4" → "GELSON'S MARKETS".
  s = s.replace(/\s*#\s?\d+.*$/, "").replace(/\s+\d{3,}.*$/, "");
  // A location after a dash: "CANYON COFFEE - ECHO" → "CANYON COFFEE".
  s = s.replace(/^(.{3,}?)\s+-\s+.*$/, "$1");
  // City + state at the very end: "BLUE DOOR CAFE AUSTIN TX".
  s = s.replace(new RegExp(`(?<!\\b(?:of|in|at|the|and|OF|IN|AT|THE|AND))\\s+(${US_STATES})$`), "");
  s = s.replace(/[\s,;:*-]+$/, "").trim();

  if (!s) s = raw.trim();
  for (const [re, brand] of BRANDS) if (re.test(s)) return brand;
  // A web address on its own: "noodlehut.com" → "Noodlehut".
  const site = s.match(/^(?:www\.)?([a-z0-9-]+)\.(?:com|net|org|co|io)$/i);
  if (site) return niceCase(site[1].replace(/-/g, " "));
  return niceCase(s);
}

/** The memo on a peer payment: `Sam Lee "pizza 🍕 (splitwise.com)"` → "pizza 🍕". */
export function peerMemo(name: string): string | null {
  const m = name.match(/^[^"“*]{2,40}?\s*["“](.+)["”]\s*$/);
  if (!m || /^zelle\b/i.test(name)) return null;
  const memo = m[1]
    .replace(/\(?\s*(on\s+)?splitwise\.com\s*\)?/gi, "")
    .replace(/^\d+\s*x\s+/i, "")
    .replace(/partiful\.com\s*🎟\s*for\s*/i, "")
    .replace(/^["“]|["”]\s*🎉?$/g, "")
    .trim();
  return memo || null;
}

/** Pick the display name: the bank's merchant if it's a real name, otherwise clean the raw text. */
export function pickMerchant(name: string, bankMerchant?: string | null): string {
  const cleaned = cleanMerchant(name);
  const bank = bankMerchant?.trim();
  if (!bank || looksRaw(bank) || /^(checkcard|purchase)$/i.test(bank)) return cleaned;
  // The bank sometimes names the middleman (DoorDash, Eventbrite, Toast) instead of the place itself.
  if (MIDDLEMEN.test(bank) && cleaned && !MIDDLEMEN.test(cleaned) && cleaned.toLowerCase() !== bank.toLowerCase()) return cleaned;
  return bank;
}

const MIDDLEMEN = /^(doordash|eventbrite|toast|square|grubhub|seamless|postmates|paypal|stripe|shopify|clover|sumup|ticketweb|ticketmaster)$/i;
