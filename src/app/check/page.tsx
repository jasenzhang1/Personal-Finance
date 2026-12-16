import Link from "next/link";
import clsx from "clsx";
import { connection } from "next/server";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { CheckControls, StatementCheckCard } from "@/components/CheckView";
import { getDb } from "@/lib/db";
import { auditYear, BUCKETS } from "@/lib/audit";
import { getAccounts } from "@/lib/queries";
import { fmtDate, money, monthLabel, today } from "@/lib/format";

export default async function CheckPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  await connection();
  const sp = await searchParams;
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : today().slice(0, 4);
  const r = auditYear(getDb(), year);
  const accounts = await getAccounts();
  const problems = r.attention.filter((a) => a.key !== "pending").reduce((s, a) => s + a.count, 0) + r.gaps.length + r.duplicates.length + r.loneTransfers.length;
  const years = [0, 1, 2].map((i) => String(Number(today().slice(0, 4)) - i));

  return (
    <>
      <PageHeader
        title="Check everything"
        subtitle="Every line from every statement should land somewhere: spending, a payback, income, investing, or hidden on purpose. This finds what doesn't."
        actions={<CheckControls year={year} years={years} />}
      />

      <div
        className={clsx(
          "mb-6 rounded-2xl border p-5",
          problems ? "border-warn-bg bg-warn-bg/40" : "border-good-bg bg-good-bg/50",
        )}
      >
        <div className="text-lg font-semibold">
          {problems ? `${problems} thing${problems === 1 ? "" : "s"} to look at in ${year}` : `Everything in ${year} is accounted for`}
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {r.total.toLocaleString()} transactions across your accounts. {r.totals.spend.toLocaleString()} spending, {r.totals.payback} paybacks,{" "}
          {r.totals.income} income, {r.totals.investing} investing, {r.totals.hidden} hidden
          {r.totals.untagged ? `, ${r.totals.untagged} with no tag` : ""}.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle sub="Fix these and every transaction is counted the right way.">Needs you</CardTitle>
          {r.attention.length === 0 ? (
            <p className="text-sm text-ink-3">Nothing. Every transaction has a home.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {r.attention.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex items-center gap-3 py-3 hover:opacity-80">
                    <span className="tabular w-10 text-right text-lg font-semibold">{a.count}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{a.label}</span>
                      <span className="block text-xs text-ink-3">{a.hint}</span>
                    </span>
                    <span className="tabular text-sm text-ink-2">{money(a.amount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle sub="Long stretches with no transactions in an account that's normally busy. A statement or bank feed is probably missing.">
            Missing stretches
          </CardTitle>
          {r.gaps.length === 0 ? (
            <p className="text-sm text-ink-3">No gaps found.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line text-sm">
              {r.gaps.map((g) => (
                <li key={`${g.accountId}-${g.from}`} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0 truncate">{g.account}</span>
                  <span className="tabular whitespace-nowrap text-ink-2">
                    {fmtDate(g.from, { month: "short", day: "numeric" })} – {fmtDate(g.to, { month: "short", day: "numeric", year: "numeric" })}{" "}
                    <Badge tone="warn">{g.days} days</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle sub="Money moved between your own accounts should show up on both. These only show up once.">Transfers with one side missing</CardTitle>
          <RefList items={r.loneTransfers} empty="Every transfer has its other side." />
        </Card>

        <Card>
          <CardTitle sub="The same amount twice in a few days, once from the bank feed and once from an imported file (or pending and posted).">
            Possible duplicates
          </CardTitle>
          {r.duplicates.length === 0 ? (
            <p className="text-sm text-ink-3">None found.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line text-sm">
              {r.duplicates.map(([a, b]) => (
                <li key={`${a.id}-${b.id}`} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0 truncate">
                    <Link className="hover:underline" href={`/transactions?view=all&open=${a.id}`}>{a.name}</Link> ·{" "}
                    <Link className="hover:underline" href={`/transactions?view=all&open=${b.id}`}>{b.name}</Link>
                  </span>
                  <span className="tabular whitespace-nowrap text-ink-2">
                    {fmtDate(a.date, { month: "short", day: "numeric" })} · {money(Math.abs(a.amount))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <StatementCheckCard accounts={accounts.map((a) => ({ id: a.id, label: `${a.institution} · ${a.name}` }))} />
      </div>

      <Card className="mt-6" pad={false}>
        <div className="px-5 pt-5">
          <CardTitle sub="How every transaction this year is counted, month by month. The rows add up to the total.">Where everything went</CardTitle>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y border-line bg-surface-2 text-xs text-ink-2">
              <tr>
                <th className="px-5 py-2 text-left font-medium">Month</th>
                {BUCKETS.map((b) => (
                  <th key={b.key} className="px-3 py-2 text-right font-medium" title={b.hint}>
                    {b.label}
                  </th>
                ))}
                <th className="px-5 py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {r.months.map((m) => (
                <tr key={m.month} className="border-b border-line last:border-b-0">
                  <td className="px-5 py-2">
                    <Link href={`/transactions?view=all&month=${m.month}`} className="hover:underline">
                      {monthLabel(m.month)}
                    </Link>
                  </td>
                  {BUCKETS.map((b) => (
                    <td key={b.key} className={clsx("tabular px-3 py-2 text-right", !m.counts[b.key] && "text-ink-3", b.key === "untagged" && m.counts[b.key] > 0 && "font-semibold text-warn-ink")}>
                      {m.counts[b.key] || "·"}
                    </td>
                  ))}
                  <td className="tabular px-5 py-2 text-right font-medium">{m.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function RefList({ items, empty }: { items: { id: number; date: string; name: string; amount: number; account: string }[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-ink-3">{empty}</p>;
  return (
    <ul className="flex max-h-80 flex-col divide-y divide-line overflow-y-auto text-sm">
      {items.map((t) => (
        <li key={t.id}>
          <Link href={`/transactions?view=all&open=${t.id}`} className="flex items-center justify-between gap-3 py-2 hover:opacity-80">
            <span className="min-w-0">
              <span className="block truncate">{t.name}</span>
              <span className="block truncate text-xs text-ink-3">
                {fmtDate(t.date, { month: "short", day: "numeric", year: "numeric" })} · {t.account}
              </span>
            </span>
            <span className="tabular whitespace-nowrap">{money(t.amount)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
