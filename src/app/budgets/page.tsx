import Link from "next/link";
import { Badge, Card, MonthNav, PageHeader, Progress, Stat } from "@/components/ui";
import { AutoBudgetButton, BudgetInput } from "@/components/BudgetControls";
import { budgetsForMonth } from "@/lib/queries";
import { money, monthEnd, monthLabel, today, ym } from "@/lib/format";

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ month?: string; all?: string }> }) {
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : ym(today());
  const rows = await budgetsForMonth(month);

  // How far through the month are we? Used to tell "on pace" from "ahead of pace".
  const isCurrent = month === ym(today());
  const days = Number(monthEnd(month).slice(8));
  const elapsed = isCurrent ? Number(today().slice(8)) / days : month < ym(today()) ? 1 : 0;

  const budgeted = rows.filter((r) => r.budget != null);
  const unbudgeted = rows.filter((r) => r.budget == null && r.spent > 0.5);
  const totalBudget = budgeted.reduce((s, r) => s + (r.budget ?? 0), 0);
  const totalSpent = budgeted.reduce((s, r) => s + Math.max(0, r.spent), 0);
  const otherSpent = unbudgeted.reduce((s, r) => s + r.spent, 0);
  const showAll = sp.all === "1";
  const list = showAll ? rows : budgeted;

  const groups = new Map<string, typeof list>();
  list.forEach((r) => groups.set(r.group_name, [...(groups.get(r.group_name) ?? []), r]));

  return (
    <>
      <PageHeader
        title="Budgets"
        subtitle="Monthly limits per category. Spending counts only your share of split bills."
        actions={
          <>
            <AutoBudgetButton />
            <MonthNav month={month} basePath="/budgets" label={monthLabel(month, true)} extra={showAll ? "&all=1" : ""} />
          </>
        }
      />

      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label="Budgeted" value={money(totalBudget, { cents: false })} hint={`${budgeted.length} categories`} />
          <Stat label="Spent" value={money(totalSpent, { cents: false })} hint={totalBudget ? `${Math.round((totalSpent / totalBudget) * 100)}% used` : undefined} />
          <Stat
            label={totalBudget - totalSpent >= 0 ? "Left to spend" : "Over budget"}
            value={<span className={totalBudget - totalSpent >= 0 ? "" : "text-bad-ink"}>{money(Math.abs(totalBudget - totalSpent), { cents: false })}</span>}
            hint={isCurrent ? `${days - Number(today().slice(8))} days left` : undefined}
          />
          <Stat label="Unbudgeted spending" value={money(otherSpent, { cents: false })} hint={`${unbudgeted.length} categories without a budget`} />
        </div>
        {totalBudget > 0 && (
          <div className="relative mt-5">
            <Progress value={totalSpent / totalBudget} tone={totalSpent > totalBudget ? "bad" : totalSpent / totalBudget > elapsed + 0.1 ? "warn" : "accent"} className="h-3" />
            {isCurrent && <div className="absolute -top-1 h-5 w-0.5 rounded bg-ink/60" style={{ left: `${elapsed * 100}%` }} title="Today" />}
          </div>
        )}
      </Card>

      <div className="mt-5 mb-3 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Categories</h2>
        <Link href={`/budgets?month=${month}${showAll ? "" : "&all=1"}`} className="text-xs font-medium text-accent">
          {showAll ? "Only budgeted categories" : "Show every category"}
        </Link>
      </div>

      {list.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">
            No budgets yet. Click <b>Suggest from last 3 months</b>, or{" "}
            <Link href={`/budgets?month=${month}&all=1`} className="text-accent">
              set them by hand
            </Link>
            .
          </p>
        </Card>
      ) : (
        <Card pad={false}>
          {[...groups.entries()].map(([group, items]) => (
            <div key={group}>
              <div className="border-b border-line bg-surface-2 px-5 py-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">{group}</div>
              <ul>
                {items.map((r) => {
                  const ratio = r.budget ? r.spent / r.budget : 0;
                  const over = r.budget != null && r.spent > r.budget;
                  const ahead = !over && r.budget != null && ratio > elapsed + 0.15 && elapsed < 1;
                  return (
                    <li key={r.category_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3 last:border-b-0 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem_6rem]">
                      <Link href={`/transactions?category=${r.category_id}&month=${month}`} className="flex items-center gap-2.5 text-sm font-medium hover:text-accent">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">{r.icon}</span>
                        <span className="truncate">{r.category}</span>
                        {over && <Badge tone="bad">Over</Badge>}
                        {ahead && <Badge tone="warn">Ahead of pace</Badge>}
                      </Link>
                      <div className="order-last col-span-2 md:order-none md:col-span-1">
                        {r.budget != null ? (
                          <Progress value={ratio} tone={over ? "bad" : ahead ? "warn" : "accent"} />
                        ) : (
                          <span className="text-xs text-ink-3">No budget</span>
                        )}
                      </div>
                      <div className="tabular text-right text-sm">
                        <div className="font-medium">{money(r.spent, { cents: false })}</div>
                        {r.budget != null && (
                          <div className={`text-xs ${over ? "text-bad-ink" : "text-ink-3"}`}>
                            {over ? `${money(r.spent - r.budget, { cents: false })} over` : `${money(r.budget - r.spent, { cents: false })} left`}
                          </div>
                        )}
                      </div>
                      <div className="hidden justify-end md:flex">
                        <BudgetInput categoryId={r.category_id} value={r.budget} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </Card>
      )}

      {!showAll && unbudgeted.length > 0 && (
        <Card className="mt-5">
          <div className="mb-2 text-sm font-semibold">Spending without a budget</div>
          <ul className="flex flex-wrap gap-2">
            {unbudgeted.map((r) => (
              <li key={r.category_id}>
                <Link href={`/transactions?category=${r.category_id}&month=${month}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs hover:bg-hover">
                  {r.icon} {r.category} <span className="tabular font-medium">{money(r.spent, { cents: false })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
