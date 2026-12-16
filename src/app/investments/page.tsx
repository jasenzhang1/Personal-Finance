import clsx from "clsx";
import Link from "next/link";
import { Card, CardTitle, Empty, InstitutionLogo, PageHeader, Segmented, Stat, btn } from "@/components/ui";
import { BalanceChart } from "@/components/charts";
import { balanceHistory, getAccounts, holdings, investmentIncome } from "@/lib/queries";
import { money, pct, today } from "@/lib/format";
import { addDays } from "@/lib/recurring";

// Fixed order = fixed color per asset class (validated categorical slots 1-5).
const CLASSES = [
  { key: "stocks", label: "Stocks", types: ["equity"], color: "var(--series-1)" },
  { key: "funds", label: "Funds & ETFs", types: ["etf", "mutual fund"], color: "var(--series-2)" },
  { key: "bonds", label: "Bonds", types: ["fixed income"], color: "var(--series-3)" },
  { key: "crypto", label: "Crypto", types: ["cryptocurrency", "crypto"], color: "var(--series-4)" },
  { key: "cash", label: "Cash", types: ["cash"], color: "var(--series-5)" },
  { key: "other", label: "Other", types: [], color: "var(--series-7)" },
];
const classOf = (type: string) => CLASSES.find((c) => c.types.includes(type.toLowerCase())) ?? CLASSES[CLASSES.length - 1];

const RANGES: Record<string, number> = { "1m": 30, "3m": 90, "6m": 180, "1y": 365 };

export default async function InvestmentsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const sp = await searchParams;
  const range = sp.range && RANGES[sp.range] ? sp.range : "6m";
  const [rows, accounts, history, divs] = await Promise.all([
    holdings(),
    getAccounts(),
    balanceHistory(RANGES[range], (t) => t === "investment"),
    investmentIncome(addDays(today(), -365), today()),
  ]);
  const invAccounts = accounts.filter((a) => a.type === "investment" && !a.hidden);

  if (!invAccounts.length) {
    return (
      <>
        <PageHeader title="Investments" />
        <Empty
          title="No investment accounts yet"
          action={
            <Link href="/accounts" className={btn.primary}>
              Link a brokerage
            </Link>
          }
        >
          Link Fidelity, Robinhood, Schwab, Vanguard and more to see holdings, allocation and performance.
        </Empty>
      </>
    );
  }

  const total = invAccounts.reduce((s, a) => s + a.balance, 0);
  const withBasis = rows.filter((h) => h.cost_basis != null && h.type !== "cash");
  const basis = withBasis.reduce((s, h) => s + (h.cost_basis ?? 0), 0);
  const gain = withBasis.reduce((s, h) => s + h.value, 0) - basis;
  const series = history.map((h) => ({ date: h.date, value: h.value }));
  const startVal = series[0]?.value ?? total;
  const change = total - startVal;

  const alloc = CLASSES.map((c) => ({ ...c, value: rows.filter((h) => classOf(h.type) === c).reduce((s, h) => s + h.value, 0) })).filter((c) => c.value > 0);
  const allocTotal = alloc.reduce((s, c) => s + c.value, 0) || 1;

  // collapse the same ticker held in several accounts
  const byTicker = new Map<string, (typeof rows)[number] & { accounts: string[] }>();
  for (const h of rows) {
    const k = h.ticker ?? h.name;
    const cur = byTicker.get(k);
    if (cur) {
      cur.quantity += h.quantity;
      cur.value += h.value;
      cur.cost_basis = cur.cost_basis != null && h.cost_basis != null ? cur.cost_basis + h.cost_basis : null;
      cur.accounts.push(h.institution);
    } else byTicker.set(k, { ...h, accounts: [h.institution] });
  }
  const positions = [...byTicker.values()].sort((a, b) => b.value - a.value);

  return (
    <>
      <PageHeader
        title="Investments"
        subtitle="Holdings across every brokerage and retirement account."
        actions={
          <Segmented
            active={range}
            items={Object.keys(RANGES).map((r) => ({ key: r, label: r.toUpperCase(), href: `/investments?range=${r}` }))}
          />
        }
      />

      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat
            label="Portfolio value"
            value={money(total)}
            hint={
              <span className={change >= 0 ? "text-good-ink" : "text-bad-ink"}>
                {change >= 0 ? "▲" : "▼"} {money(Math.abs(change))} ({pct(startVal ? change / startVal : 0)}) · {range.toUpperCase()}
              </span>
            }
          />
          <Stat
            label="Total gain"
            value={<span className={gain >= 0 ? "text-pos" : "text-bad-ink"}>{money(gain, { sign: true })}</span>}
            hint={basis ? `${pct(gain / basis)} on ${money(basis, { cents: false })} invested` : "cost basis unavailable"}
          />
          <Stat label="Dividends & interest" value={money(divs)} hint="last 12 months, all accounts" />
          <Stat label="Accounts" value={invAccounts.length} hint={[...new Set(invAccounts.map((a) => a.institution))].join(", ")} />
        </div>
        <div className="mt-5">
          <BalanceChart data={series} label="Portfolio" height={240} />
        </div>
        <p className="mt-2 text-[11px] text-ink-3">Change includes your contributions, not only market growth.</p>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardTitle>Allocation</CardTitle>
          <div className="flex h-4 w-full gap-[2px] overflow-hidden rounded-md">
            {alloc.map((c) => (
              <div key={c.key} style={{ width: `${(c.value / allocTotal) * 100}%`, background: c.color }} title={`${c.label}: ${money(c.value)}`} />
            ))}
          </div>
          <ul className="mt-4 flex flex-col gap-2.5">
            {alloc.map((c) => (
              <li key={c.key} className="flex items-center gap-2.5 text-sm">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
                <span className="flex-1">{c.label}</span>
                <span className="tabular text-ink-2">{((c.value / allocTotal) * 100).toFixed(1)}%</span>
                <span className="tabular w-24 text-right font-medium">{money(c.value, { cents: false })}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 border-t border-line pt-4">
            <div className="mb-3 text-xs font-semibold tracking-wide text-ink-2 uppercase">By account</div>
            <ul className="flex flex-col gap-3">
              {invAccounts.map((a) => (
                <li key={a.id} className="flex items-center gap-3 text-sm">
                  <InstitutionLogo name={a.institution} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{a.name}</div>
                    <div className="text-xs text-ink-3">{a.institution}</div>
                  </div>
                  <span className="tabular font-medium">{money(a.balance)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card className="lg:col-span-2" pad={false}>
          <div className="px-5 pt-5">
            <CardTitle sub="Combined across accounts">Holdings</CardTitle>
          </div>
          <div className="overflow-x-auto">
            <table className="tabular w-full text-sm">
              <thead>
                <tr className="border-y border-line bg-surface-2 text-left text-xs text-ink-3">
                  <th className="px-5 py-2 font-medium">Holding</th>
                  <th className="px-3 py-2 text-right font-medium">Shares</th>
                  <th className="px-3 py-2 text-right font-medium">Price</th>
                  <th className="px-3 py-2 text-right font-medium">Value</th>
                  <th className="px-3 py-2 text-right font-medium">Gain</th>
                  <th className="px-5 py-2 text-right font-medium">Weight</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((h) => {
                  const g = h.cost_basis != null && h.type !== "cash" ? h.value - h.cost_basis : null;
                  const cls = classOf(h.type);
                  return (
                    <tr key={h.ticker ?? h.name} className="border-b border-line last:border-b-0">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="h-8 w-1 rounded-full" style={{ background: cls.color }} title={cls.label} />
                          <div className="min-w-0">
                            <div className="font-semibold">{h.ticker ?? "—"}</div>
                            <div className="max-w-60 truncate text-xs text-ink-3">
                              {h.name} · {[...new Set(h.accounts)].join(", ")}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">{h.type === "cash" ? "—" : h.quantity.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                      <td className="px-3 py-3 text-right">{h.type === "cash" || h.price == null ? "—" : money(h.price)}</td>
                      <td className="px-3 py-3 text-right font-medium">{money(h.value)}</td>
                      <td className={clsx("px-3 py-3 text-right", g == null ? "text-ink-3" : g >= 0 ? "text-pos" : "text-bad-ink")}>
                        {g == null ? (
                          "—"
                        ) : (
                          <>
                            {money(g, { sign: true })}
                            <div className="text-xs">{pct(h.cost_basis ? g / h.cost_basis : 0)}</div>
                          </>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-ink-2">{((h.value / allocTotal) * 100).toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
