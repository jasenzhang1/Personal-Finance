import Link from "next/link";
import { Badge, Card, CardTitle, Empty, PageHeader, Stat } from "@/components/ui";
import { recurring } from "@/lib/queries";
import { fmtDate, money, today } from "@/lib/format";
import { addDays } from "@/lib/recurring";

const FREQ: Record<string, string> = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

export default async function RecurringPage() {
  const items = await recurring();
  const monthly = items.reduce((s, i) => s + i.monthlyCost, 0);
  const subs = items.filter((i) => i.category === "Subscriptions");
  const next30 = items.filter((i) => i.nextDate <= addDays(today(), 30));
  const changed = items.filter((i) => i.priceChanged);

  return (
    <>
      <PageHeader title="Recurring" subtitle="Bills and subscriptions detected automatically from your transaction history." />
      {items.length === 0 ? (
        <Empty title="Nothing recurring found yet">We need a few months of history to spot repeating charges.</Empty>
      ) : (
        <>
          <Card>
            <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
              <Stat label="Per month" value={money(monthly)} hint={`${money(monthly * 12, { cents: false })} a year`} />
              <Stat label="Subscriptions" value={subs.length} hint={`${money(subs.reduce((s, i) => s + i.monthlyCost, 0))}/mo`} />
              <Stat label="Due next 30 days" value={money(next30.reduce((s, i) => s + i.lastAmount, 0))} hint={`${next30.length} charges`} />
              <Stat label="Price changes" value={changed.length} hint={changed.length ? changed.map((c) => c.merchant).join(", ") : "none detected"} />
            </div>
          </Card>

          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card className="lg:col-span-2" pad={false}>
              <div className="px-5 pt-5">
                <CardTitle sub="Sorted by next expected charge">All recurring</CardTitle>
              </div>
              <ul>
                {items.map((i) => (
                  <li key={i.merchant} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-line px-5 py-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]">
                    <div className="min-w-0">
                      <Link href={`/transactions?q=${encodeURIComponent(i.merchant)}`} className="truncate text-sm font-medium hover:text-accent">
                        {i.merchant}
                      </Link>
                      <div className="text-xs text-ink-3">
                        {i.category} · {i.occurrences} payments
                      </div>
                    </div>
                    <div className="hidden text-sm text-ink-2 md:block">{FREQ[i.frequency]}</div>
                    <div className="hidden text-sm md:block">
                      {fmtDate(i.nextDate, { weekday: "short", month: "short", day: "numeric" })}
                      <div className="text-xs text-ink-3">last {fmtDate(i.lastDate)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular text-sm font-medium">{money(i.lastAmount)}</div>
                      {i.priceChanged && i.previousAmount != null && (
                        <Badge tone="warn">
                          {i.lastAmount > i.previousAmount ? "▲" : "▼"} was {money(i.previousAmount)}
                        </Badge>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <CardTitle>Next 30 days</CardTitle>
              <ol className="relative flex flex-col gap-4 border-l border-line pl-4">
                {next30.map((i) => (
                  <li key={i.merchant} className="relative">
                    <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full border-2 border-surface bg-s1" />
                    <div className="text-xs text-ink-3">{fmtDate(i.nextDate, { weekday: "short", month: "short", day: "numeric" })}</div>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{i.merchant}</span>
                      <span className="tabular">{money(i.lastAmount)}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
