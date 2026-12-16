import Link from "next/link";
import clsx from "clsx";
import { Card, CardTitle, Delta, MonthNav, PageHeader, Segmented, Stat } from "@/components/ui";
import { TagBreakdown } from "@/components/TagBreakdown";
import { getCategories, monthRange, summaryItems, yearInvesting, yearTagCells } from "@/lib/queries";
import { buildTagStacks, buildYearGrid } from "@/lib/summary";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function SummaryPage({ searchParams }: { searchParams: Promise<{ month?: string; view?: string; tag?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "revenue" ? "revenue" : "expenses";
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : ym(today());
  const year = Number(month.slice(0, 4));
  const prevMonth = shiftMonth(month, -1);

  const [items, prevItems, cells, categories, investing] = await Promise.all([
    summaryItems(...monthRange(month), view),
    summaryItems(...monthRange(prevMonth), view),
    yearTagCells(year, view),
    getCategories(),
    yearInvesting(year),
  ]);

  const stacks = buildTagStacks(items);
  const total = items.reduce((s, i) => s + i.amount, 0);
  const prevTotal = prevItems.reduce((s, i) => s + i.amount, 0);
  const biggest = items.reduce<(typeof items)[number] | null>((b, i) => (!b || i.amount > b.amount ? i : b), null);
  const daysInMonth = Number(monthRange(month)[1].slice(8, 10));
  const daysSoFar = month === ym(today()) ? Number(today().slice(8, 10)) : daysInMonth;
  const grid = buildYearGrid(cells, categories.filter((c) => c.kind === (view === "expenses" ? "expense" : "income")));
  const isExp = view === "expenses";
  const q = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    Object.entries({ view, month, ...patch }).forEach(([k, v]) => v && p.set(k, v));
    return `/summary?${p.toString()}`;
  };
  const activeMonth = Number(month.slice(5, 7));
  const investedThisMonth = investing[activeMonth - 1];
  const showInvesting = isExp && investing.some((v) => Math.abs(v) >= 0.005);

  return (
    <>
      <PageHeader
        title="Monthly summary"
        subtitle={
          isExp
            ? "How much went to each tag. Each column is stacked with that month's purchases: oldest at the bottom, newest on top."
            : "Where your money came from, by tag. Each column is stacked oldest at the bottom, newest on top."
        }
        actions={
          <>
            <Segmented
              active={view}
              items={[
                { key: "expenses", label: "Expenses", href: `/summary?month=${month}` },
                { key: "revenue", label: "Revenue", href: `/summary?month=${month}&view=revenue` },
              ]}
            />
            <MonthNav month={month} basePath="/summary" label={monthLabel(month, true)} extra={isExp ? "" : "&view=revenue"} />
          </>
        }
      />

      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label={isExp ? "Total spent" : "Total received"} value={<span className={clsx(!isExp && "text-pos")}>{money(total)}</span>}>
            <div className="mt-1">
              <Delta value={prevTotal > 0 ? (total - prevTotal) / prevTotal : null} inverse={isExp} suffix={`vs ${monthLabel(prevMonth)} (${money(prevTotal, { cents: false })})`} />
            </div>
            {isExp && Math.abs(investedThisMonth) >= 0.005 && (
              <div className="mt-1 text-xs text-ink-3">
                📈 {investedThisMonth >= 0 ? "Invested" : "Took out of investments"} {money(Math.abs(investedThisMonth))} (not counted as spending)
              </div>
            )}
          </Stat>
          <Stat label={isExp ? "Purchases" : "Payments"} value={items.length} hint={stacks.length ? `across ${stacks.length} tag${stacks.length === 1 ? "" : "s"}` : undefined} />
          <Stat
            label={isExp ? "Biggest purchase" : "Biggest payment"}
            value={biggest ? money(biggest.amount) : "—"}
            hint={biggest ? `${biggest.merchant} · ${fmtDate(biggest.date)}` : undefined}
          />
          <Stat label="Per day" value={money(total / Math.max(1, daysSoFar))} hint={month === ym(today()) ? `over the ${daysSoFar} days so far` : `over ${daysInMonth} days`} />
        </div>
      </Card>

      <Card className="mt-5">
        <TagBreakdown key={`${view}-${month}`} stacks={stacks} view={view} monthLabel={monthLabel(month, true)} initialTag={sp.tag ? Number(sp.tag) : undefined} />
      </Card>

      <Card className="mt-5" pad={false}>
        <div className="p-5 pb-0">
          <CardTitle sub={`Each tag's total for every month of ${year}. Click a number to see that month's breakdown.`}>
            {isExp ? "Expenses" : "Revenue"} by month, {year}
          </CardTitle>
        </div>
        {grid.rows.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-ink-3">Nothing tagged in {year} yet.</p>
        ) : (
          <div className="overflow-x-auto pb-2">
            <table className="w-full min-w-[960px] border-collapse text-sm">
              <thead>
                <tr className="border-y border-line bg-surface-2 text-xs text-ink-2">
                  <th className="sticky left-0 bg-surface-2 px-5 py-2 text-left font-medium">Tag</th>
                  {MONTHS.map((m, i) => (
                    <th key={m} className={clsx("px-2 py-2 text-right font-medium", i + 1 === activeMonth && "text-ink")}>
                      <Link href={q({ month: `${year}-${String(i + 1).padStart(2, "0")}` })} className="hover:text-accent">
                        {m}
                      </Link>
                    </th>
                  ))}
                  <th className="px-5 py-2 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((r) => (
                  <tr key={`${r.type}-${r.category_id ?? r.label}`} className={clsx("border-b border-line", r.type === "subtotal" && "bg-surface-2 text-ink-2")}>
                    <th
                      scope="row"
                      className={clsx("sticky left-0 px-5 py-1.5 text-left whitespace-nowrap", r.type === "subtotal" ? "bg-surface-2 text-xs font-medium" : "bg-surface font-medium")}
                    >
                      {r.type === "tag" ? (
                        <>
                          <span className="mr-1.5">{r.icon}</span>
                          {r.label}
                        </>
                      ) : (
                        <span className="pl-6">{r.label} subtotal</span>
                      )}
                    </th>
                    {r.months.map((v, i) => {
                      const cell = Math.abs(v) < 0.005 ? <span className="text-ink-3">–</span> : money(v, { cents: false });
                      return (
                        <td key={i} className={clsx("tabular px-2 py-1.5 text-right", i + 1 === activeMonth && "bg-accent-soft/50", r.type === "subtotal" && "text-xs")}>
                          {r.type === "tag" && Math.abs(v) >= 0.005 ? (
                            <Link href={q({ month: `${year}-${String(i + 1).padStart(2, "0")}`, tag: String(r.category_id) })} className="hover:text-accent hover:underline">
                              {cell}
                            </Link>
                          ) : (
                            cell
                          )}
                        </td>
                      );
                    })}
                    <td className={clsx("tabular px-5 py-1.5 text-right font-semibold", r.type === "subtotal" && "text-xs")}>{money(r.total, { cents: false })}</td>
                  </tr>
                ))}
                <tr className="bg-surface-2 font-semibold">
                  <th scope="row" className="sticky left-0 bg-surface-2 px-5 py-2 text-left">
                    Total
                  </th>
                  {grid.totals.map((v, i) => (
                    <td key={i} className={clsx("tabular px-2 py-2 text-right", i + 1 === activeMonth && "bg-accent-soft/50", !isExp && v > 0 && "text-pos")}>
                      {Math.abs(v) < 0.005 ? <span className="font-normal text-ink-3">–</span> : money(v, { cents: false })}
                    </td>
                  ))}
                  <td className={clsx("tabular px-5 py-2 text-right", !isExp && "text-pos")}>{money(grid.total, { cents: false })}</td>
                </tr>
                {showInvesting && (
                  <tr className="border-t-2 border-line text-ink-2">
                    <th scope="row" className="sticky left-0 bg-surface px-5 py-2 text-left font-medium whitespace-nowrap">
                      📈 Investing <span className="text-xs font-normal text-ink-3">(not in total)</span>
                    </th>
                    {investing.map((v, i) => (
                      <td key={i} className={clsx("tabular px-2 py-2 text-right", i + 1 === activeMonth && "bg-accent-soft/50")}>
                        {Math.abs(v) < 0.005 ? <span className="text-ink-3">–</span> : money(v, { cents: false })}
                      </td>
                    ))}
                    <td className="tabular px-5 py-2 text-right font-semibold">{money(investing.reduce((a, b) => a + b, 0), { cents: false })}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {isExp && (
        <p className="mt-3 text-xs text-ink-3">
          Amounts are your share: if friends owe you part of a purchase, only your part is counted. Refunds tagged as an expense lower that tag&apos;s total.
        </p>
      )}
    </>
  );
}
