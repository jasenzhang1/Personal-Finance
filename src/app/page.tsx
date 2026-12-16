import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Handshake } from "lucide-react";
import { Amount, Avatar, Badge, Card, CardLink, CardTitle, Delta, InstitutionLogo, PageHeader, Stat } from "@/components/ui";
import { BalanceChart, SpendingPaceChart } from "@/components/charts";
import { CategoryBars } from "@/components/CategoryBars";
import {
  balanceHistory,
  getAccounts,
  isLiability,
  listClaims,
  listTransactions,
  matchSuggestions,
  monthRange,
  netWorthOf,
  periodSummary,
  recurring,
  spendingByCategory,
  spendingPace,
} from "@/lib/queries";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";

export default async function Dashboard() {
  const accounts = await getAccounts();
  if (!accounts.length) redirect("/accounts?welcome=1");

  const month = ym(today());
  const [from, to] = monthRange(month);
  const prev = shiftMonth(month, -1);
  // compare to the same point last month, not the whole month
  const dayOfMonth = Number(today().slice(8));
  const prevTo = `${prev}-${String(Math.min(dayOfMonth, Number(monthRange(prev)[1].slice(8)))).padStart(2, "0")}`;

  const [summary, prevSummary, history, pace, cats, txns, claims, suggestions, subs] = await Promise.all([
    periodSummary(from, to),
    periodSummary(`${prev}-01`, prevTo),
    balanceHistory(90),
    spendingPace(month),
    spendingByCategory(from, to),
    listTransactions({ limit: 8 }),
    listClaims(),
    matchSuggestions(),
    recurring(),
  ]);

  const nw = netWorthOf(accounts);
  const nw30 = history.find((h) => h.date >= shiftDays(30))?.value;
  const nwChange = nw30 ? nw.netWorth - nw30 : null;

  const open = claims.filter((c) => c.status === "outstanding" || c.status === "partial");
  const owed = open.reduce((s, c) => s + c.remaining, 0);
  const byPerson = new Map<string, number>();
  open.forEach((c) => byPerson.set(c.person, (byPerson.get(c.person) ?? 0) + c.remaining));
  const people = [...byPerson.entries()].sort((a, b) => b[1] - a[1]);
  const upcoming = subs.filter((s) => s.nextDate <= shiftDays(-14)).slice(0, 5);

  const groups = [
    { label: "Cash", types: ["cash", "wallet"] },
    { label: "Credit cards", types: ["credit"] },
    { label: "Investments", types: ["investment"] },
    { label: "Loans", types: ["loan"] },
  ];

  return (
    <>
      <PageHeader title={greeting()} subtitle={`Here's where things stand for ${monthLabel(month, true)}.`} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Stat
              label="Net worth"
              value={money(nw.netWorth)}
              hint={
                nwChange != null && (
                  <span className={nwChange >= 0 ? "text-good-ink" : "text-bad-ink"}>
                    {nwChange >= 0 ? "▲" : "▼"} {money(Math.abs(nwChange))} in the last 30 days
                  </span>
                )
              }
            />
            <div className="flex gap-6 text-right text-sm">
              <div>
                <div className="text-xs text-ink-3">Assets</div>
                <div className="tabular font-medium">{money(nw.assets)}</div>
              </div>
              <div>
                <div className="text-xs text-ink-3">Liabilities</div>
                <div className="tabular font-medium">{money(nw.liabilities)}</div>
              </div>
            </div>
          </div>
          <div className="mt-4">
            <BalanceChart data={history} height={190} />
          </div>
        </Card>

        <Card>
          <CardTitle action={<CardLink href="/cash-flow">Cash flow</CardLink>}>{monthLabel(month, true)} so far</CardTitle>
          <div className="flex flex-col gap-4">
            <Row label="Money in" value={<Amount value={summary.income} />} delta={<Delta value={ratio(summary.income, prevSummary.income)} />} />
            <Row
              label="Money out"
              value={<span className="tabular">{money(summary.spending)}</span>}
              delta={<Delta value={ratio(summary.spending, prevSummary.spending)} inverse />}
              note={summary.owedToYou > 0 ? `${money(summary.grossSpending)} charged · ${money(summary.owedToYou)} is friends' share` : undefined}
            />
            <div className="border-t border-line pt-4">
              <Row
                label={summary.net >= 0 ? "Saved" : "Overspent"}
                value={<span className={`tabular ${summary.net >= 0 ? "text-pos" : "text-bad-ink"}`}>{money(Math.abs(summary.net))}</span>}
                note={summary.savingsRate != null ? `${Math.round(summary.savingsRate * 100)}% savings rate` : undefined}
              />
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle sub="Cumulative spending (your share), day by day">Spending pace</CardTitle>
          <SpendingPaceChart data={pace} />
        </Card>

        <Card>
          <CardTitle action={<CardLink href="/reimbursements">View all</CardLink>}>Owed to you</CardTitle>
          {owed > 0 ? (
            <>
              <div className="text-2xl font-semibold tracking-tight">{money(owed)}</div>
              <div className="mt-0.5 text-xs text-ink-3">
                {open.length} unpaid split{open.length === 1 ? "" : "s"} · oldest {Math.max(...open.map((c) => c.age_days))} days
              </div>
              <ul className="mt-4 flex flex-col gap-2.5">
                {people.slice(0, 4).map(([name, amt]) => (
                  <li key={name} className="flex items-center gap-2.5 text-sm">
                    <Avatar name={name} size={26} />
                    <span className="flex-1 truncate">{name}</span>
                    <span className="tabular font-medium">{money(amt)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-ink-2">Nobody owes you anything. Split a transaction to start tracking.</p>
          )}
          {suggestions.length > 0 && (
            <Link
              href="/reimbursements"
              className="mt-4 flex items-center gap-2 rounded-lg bg-info-bg px-3 py-2.5 text-xs font-medium text-info-ink hover:opacity-90"
            >
              <Handshake size={15} />
              <span className="flex-1">
                {suggestions.length} incoming payment{suggestions.length === 1 ? "" : "s"} look like paybacks
              </span>
              <ArrowRight size={14} />
            </Link>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardTitle action={<CardLink href={`/cash-flow?month=${month}`}>Details</CardLink>}>Top spending this month</CardTitle>
          {cats.length ? (
            <CategoryBars
              rows={cats.map((c) => ({ key: c.category_id, icon: c.icon, label: c.category, amount: c.amount }))}
              total={summary.spending}
              limit={6}
              hrefFor={(k) => `/transactions?category=${k}&month=${month}`}
            />
          ) : (
            <p className="text-sm text-ink-3">No spending yet this month.</p>
          )}
        </Card>

        <Card>
          <CardTitle action={<CardLink href="/transactions?view=all">All transactions</CardLink>}>Recent transactions</CardTitle>
          <ul className="-mx-2 flex flex-col">
            {txns.map((t) => (
              <li key={t.id}>
                <Link href={`/transactions?open=${t.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-hover">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">{t.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {t.merchant ?? t.name}
                      {t.pending ? <Badge>Pending</Badge> : null}
                    </div>
                    <div className="truncate text-xs text-ink-3">
                      {fmtDate(t.date)} · {t.category}
                    </div>
                  </div>
                  <Amount value={t.amount} className="text-sm font-medium" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle action={<CardLink href="/recurring">All</CardLink>}>Upcoming bills</CardTitle>
            {upcoming.length ? (
              <ul className="flex flex-col gap-2.5">
                {upcoming.map((s) => (
                  <li key={s.merchant} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.merchant}</div>
                      <div className="text-xs text-ink-3">{fmtDate(s.nextDate, { weekday: "short", month: "short", day: "numeric" })}</div>
                    </div>
                    <span className="tabular">{money(s.lastAmount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">Nothing due in the next two weeks.</p>
            )}
          </Card>
          <Card>
            <CardTitle action={<CardLink href="/accounts">Manage</CardLink>}>Accounts</CardTitle>
            <ul className="flex flex-col gap-2 text-sm">
              {groups.map((g) => {
                const list = accounts.filter((a) => g.types.includes(a.type) && !a.hidden);
                if (!list.length) return null;
                const total = list.reduce((s, a) => s + a.balance, 0);
                return (
                  <li key={g.label} className="flex items-center gap-2.5">
                    <div className="flex -space-x-1.5">
                      {[...new Set(list.map((a) => a.institution))].slice(0, 3).map((i) => (
                        <span key={i} className="rounded-full ring-2 ring-surface">
                          <InstitutionLogo name={i} size={22} />
                        </span>
                      ))}
                    </div>
                    <span className="flex-1">{g.label}</span>
                    <span className="tabular font-medium">{isLiability(g.types[0]) ? `−${money(total)}` : money(total)}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, value, delta, note }: { label: string; value: React.ReactNode; delta?: React.ReactNode; note?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-ink-2">{label}</span>
        <span className="text-lg font-semibold">{value}</span>
      </div>
      {delta && <div className="mt-0.5 text-right">{delta}</div>}
      {note && <div className="mt-1 text-[11px] text-ink-3">{note}</div>}
    </div>
  );
}

const ratio = (a: number, b: number) => (b > 0 ? (a - b) / b : null);
function shiftDays(n: number) {
  const d = new Date(today() + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
