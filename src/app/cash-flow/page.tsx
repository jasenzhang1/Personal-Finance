import Link from "next/link";
import { Card, CardTitle, Delta, MonthNav, PageHeader, Segmented, Stat } from "@/components/ui";
import { CashFlowChart } from "@/components/charts";
import { CategoryBars } from "@/components/CategoryBars";
import { incomeBySource, monthRange, monthlyCashFlow, periodSummary, spendingByCategory, topMerchants } from "@/lib/queries";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<{ month?: string; view?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "year" ? "year" : "month";
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : ym(today());
  const [from, to] =
    view === "year" ? ([`${shiftMonth(month, -11)}-01`, monthRange(month)[1]] as const) : monthRange(month);
  const prevMonth = shiftMonth(month, view === "year" ? -12 : -1);
  const [pFrom, pTo] = view === "year" ? ([`${shiftMonth(prevMonth, -11)}-01`, monthRange(prevMonth)[1]] as const) : monthRange(prevMonth);

  const [summary, prev, history, cats, income, merchants] = await Promise.all([
    periodSummary(from, to),
    periodSummary(pFrom, pTo),
    monthlyCashFlow(12, month),
    spendingByCategory(from, to),
    incomeBySource(from, to),
    topMerchants(from, to, 10),
  ]);

  // roll categories up into their groups (Food & Dining, Transportation...)
  const groups = new Map<string, { amount: number; icon: string; cats: typeof cats }>();
  for (const c of cats) {
    const g = groups.get(c.group_name) ?? { amount: 0, icon: c.icon, cats: [] };
    g.amount += c.amount;
    g.cats.push(c);
    groups.set(c.group_name, g);
  }
  const groupRows = [...groups.entries()].sort((a, b) => b[1].amount - a[1].amount);
  const ratio = (a: number, b: number) => (b > 0 ? (a - b) / b : null);
  const label = view === "year" ? `12 months to ${monthLabel(month)}` : monthLabel(month, true);
  const avgSpend = history.filter((h) => h.spending > 0).reduce((s, h, _, arr) => s + h.spending / arr.length, 0);

  return (
    <>
      <PageHeader
        title="Cash flow"
        subtitle="What came in, what went out. Spending is your share: what friends owe you is taken out."
        actions={
          <>
            <Segmented
              active={view}
              items={[
                { key: "month", label: "Month", href: `/cash-flow?month=${month}` },
                { key: "year", label: "Last 12 months", href: `/cash-flow?month=${month}&view=year` },
              ]}
            />
            <MonthNav month={month} basePath="/cash-flow" label={view === "year" ? monthLabel(month) : monthLabel(month, true)} extra={view === "year" ? "&view=year" : ""} />
          </>
        }
      />

      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label="Income" value={<span className="text-pos">{money(summary.income)}</span>}>
            <div className="mt-1">
              <Delta value={ratio(summary.income, prev.income)} suffix={view === "year" ? "vs prior year" : "vs last month"} />
            </div>
          </Stat>
          <Stat
            label="Spending"
            value={money(summary.spending)}
            hint={summary.owedToYou > 0 ? `${money(summary.grossSpending)} charged − ${money(summary.owedToYou)} friends' share` : undefined}
          >
            <div className="mt-1">
              <Delta value={ratio(summary.spending, prev.spending)} inverse suffix={view === "year" ? "vs prior year" : "vs last month"} />
            </div>
          </Stat>
          <Stat
            label={summary.net >= 0 ? "Saved" : "Overspent"}
            value={<span className={summary.net >= 0 ? "text-pos" : "text-bad-ink"}>{money(Math.abs(summary.net))}</span>}
            hint={label}
          />
          <Stat
            label="Savings rate"
            value={summary.savingsRate != null ? `${Math.round(summary.savingsRate * 100)}%` : "—"}
            hint={prev.savingsRate != null ? `${Math.round(prev.savingsRate * 100)}% ${view === "year" ? "prior year" : "last month"}` : undefined}
          />
        </div>
      </Card>

      <Card className="mt-5">
        <CardTitle sub={`Average monthly spending ${money(avgSpend, { cents: false })}`}>Income vs. spending</CardTitle>
        <CashFlowChart data={history} />
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-ink-2">Show as table</summary>
          <table className="tabular mt-3 w-full text-sm">
            <thead className="text-left text-xs text-ink-3">
              <tr>
                <th className="py-1 font-medium">Month</th>
                <th className="py-1 text-right font-medium">Income</th>
                <th className="py-1 text-right font-medium">Spending</th>
                <th className="py-1 text-right font-medium">Net</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.month} className="border-t border-line">
                  <td className="py-1.5">
                    <Link href={`/cash-flow?month=${h.month}`} className="hover:text-accent">
                      {monthLabel(h.month, true)}
                    </Link>
                  </td>
                  <td className="py-1.5 text-right">{money(h.income)}</td>
                  <td className="py-1.5 text-right">{money(h.spending)}</td>
                  <td className={`py-1.5 text-right ${h.net >= 0 ? "text-pos" : "text-bad-ink"}`}>{money(h.net, { sign: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardTitle sub={label}>Spending by category</CardTitle>
          {groupRows.length === 0 && <p className="text-sm text-ink-3">No spending in this period.</p>}
          <div className="flex flex-col gap-5">
            {groupRows.map(([name, g]) => (
              <div key={name}>
                <div className="mb-1 flex items-baseline justify-between text-xs font-semibold tracking-wide text-ink-2 uppercase">
                  <span>{name}</span>
                  <span className="tabular">
                    {money(g.amount)} · {summary.spending > 0 ? Math.round((g.amount / summary.spending) * 100) : 0}%
                  </span>
                </div>
                <CategoryBars
                  rows={g.cats.map((c) => ({ key: c.category_id, icon: c.icon, label: c.category, amount: c.amount, sub: `${c.count} transaction${c.count === 1 ? "" : "s"}` }))}
                  total={summary.spending}
                  hrefFor={(k) => `/transactions?category=${k}${view === "month" ? `&month=${month}` : ""}`}
                />
              </div>
            ))}
          </div>
        </Card>

        <div className="flex flex-col gap-5 lg:col-span-2">
          <Card>
            <CardTitle sub={label}>Income sources</CardTitle>
            {income.length ? (
              <ul className="flex flex-col divide-y divide-line">
                {income.map((i) => (
                  <li key={`${i.source}-${i.category}`} className="flex items-center gap-3 py-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">{i.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{i.source}</div>
                      <div className="text-xs text-ink-3">
                        {i.category} · {i.count}× · last {fmtDate(i.last_date)}
                      </div>
                    </div>
                    <span className="tabular text-sm font-medium text-pos">{money(i.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">No income in this period.</p>
            )}
            <p className="mt-3 text-[11px] text-ink-3">
              Friends paying you back are not income. They&apos;re tracked in <Link href="/reimbursements" className="text-accent">Reimbursements</Link>.
            </p>
          </Card>
          <Card>
            <CardTitle sub={label}>Top merchants</CardTitle>
            <ol className="flex flex-col gap-2">
              {merchants.map((m, i) => (
                <li key={m.merchant} className="flex items-center gap-3 text-sm">
                  <span className="tabular w-4 text-xs text-ink-3">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <Link href={`/transactions?q=${encodeURIComponent(m.merchant)}`} className="hover:text-accent">
                      {m.merchant}
                    </Link>
                    <span className="text-xs text-ink-3"> · {m.count}×</span>
                  </span>
                  <span className="tabular font-medium">{money(m.amount)}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
