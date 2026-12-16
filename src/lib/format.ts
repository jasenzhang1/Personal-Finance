const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

export function money(n: number, opts: { cents?: boolean; sign?: boolean } = {}) {
  const f = opts.cents === false ? usd0 : usd;
  const s = f.format(Math.abs(n) < 0.005 ? 0 : n);
  return opts.sign && n > 0.004 ? `+${s}` : s;
}
export const moneyCompact = (n: number) => compact.format(n);
export const pct = (n: number, digits = 1) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(digits)}%`;

export function fmtDate(d: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}
export const monthLabel = (ym: string, long = false) =>
  new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: long ? "long" : "short", year: long ? "numeric" : undefined });

export function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export const ym = (date: string) => date.slice(0, 7);
export function shiftMonth(ymStr: string, delta: number) {
  const [y, m] = ymStr.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}
export function monthEnd(ymStr: string) {
  const [y, m] = ymStr.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
