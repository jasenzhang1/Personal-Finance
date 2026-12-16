"use client";

import clsx from "clsx";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { SummaryItem, TagStack } from "@/lib/summary";
import { niceMax, placeTotals } from "@/lib/summary";
import { fmtDate, money, moneyCompact } from "@/lib/format";

const CHART_H = 280;

type Hover = { item: SummaryItem; x: number; y: number; running: number; tagTotal: number };

/**
 * One column per tag. Each column is a stack of that month's purchases in date order, oldest at
 * the bottom and newest on top. Hover a block to see the purchase; click a column for the details.
 */
export function TagBreakdown({
  stacks,
  view,
  monthLabel,
  initialTag,
}: {
  stacks: TagStack[];
  view: "expenses" | "revenue";
  monthLabel: string;
  initialTag?: number;
}) {
  const [selected, setSelected] = useState<number | undefined>(
    stacks.some((s) => s.category_id === initialTag) ? initialTag : stacks[0]?.category_id,
  );
  const [hover, setHover] = useState<Hover | null>(null);
  const [place, setPlace] = useState<string | null>(null);

  // Column height counts what was spent; refunds (negative) are listed below but not drawn.
  const heights = stacks.map((s) => s.items.reduce((a, i) => a + Math.max(0, i.amount), 0));
  const top = niceMax(Math.max(0, ...heights));
  // 5 steps when the top is 2.5 or 5 x 10^n (so $5K steps by $1K), otherwise 4 (so $2K steps by $500).
  const lead = top / 10 ** Math.floor(Math.log10(top));
  const steps = lead === 2.5 || lead === 5 ? 5 : 4;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * top);
  const sel = stacks.find((s) => s.category_id === selected);
  const monthTotal = stacks.reduce((a, s) => a + s.total, 0);
  const isExp = view === "expenses";

  if (!stacks.length) {
    return <p className="py-10 text-center text-sm text-ink-3">No {isExp ? "expenses" : "revenue"} in {monthLabel} yet.</p>;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">
          {isExp ? "Spending" : "Revenue"} by tag · {monthLabel}
        </h2>
        <p className="text-xs text-ink-3">Hover a block for the purchase · click a column for its breakdown</p>
      </div>

      {/* chart */}
      <div className="mt-6 flex">
        <div className="relative w-12 shrink-0" style={{ height: CHART_H }} aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="tabular absolute right-2 translate-y-1/2 text-[11px] text-ink-3" style={{ bottom: (t / top) * CHART_H }}>
              {moneyCompact(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative" style={{ minWidth: stacks.length * 58 }}>
            {/* gridlines */}
            <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: CHART_H }} aria-hidden>
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute inset-x-0 border-t"
                  style={{ bottom: (t / top) * CHART_H, borderColor: t === 0 ? "var(--axis)" : "var(--grid)" }}
                />
              ))}
            </div>
            <div className="relative flex items-end gap-1.5 px-1" style={{ height: CHART_H }} onMouseLeave={() => setHover(null)}>
              {stacks.map((s, si) => {
                const isSel = s.category_id === selected;
                let running = 0;
                return (
                  <button
                    key={s.category_id}
                    type="button"
                    onClick={() => {
                      setSelected(s.category_id);
                      setPlace(null);
                    }}
                    aria-pressed={isSel}
                    aria-label={`${s.category}: ${money(s.total)} across ${s.count} ${s.count === 1 ? "item" : "items"}`}
                    className="group relative flex h-full min-w-[46px] flex-1 cursor-pointer flex-col-reverse items-center justify-start rounded-t-[5px] focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {/* invisible hit area so short columns are easy to click */}
                    <span className="absolute inset-0 rounded-t-[5px] group-hover:bg-hover/60" />
                    <span
                      className={clsx("relative flex w-full max-w-11 flex-col-reverse overflow-hidden rounded-t-[4px] transition-opacity", !isSel && selected !== undefined && "opacity-45 group-hover:opacity-80")}
                      style={{ height: (heights[si] / top) * CHART_H }}
                    >
                      {s.items.map((it, k) => {
                        if (it.amount <= 0) return null;
                        running += it.amount;
                        const r = running;
                        const dim = place !== null && isSel && it.merchant.trim().toLowerCase() !== place;
                        const hovered = hover?.item.id === it.id;
                        return (
                          <span
                            key={it.id}
                            className={clsx("block w-full shrink-0", k > 0 && "border-b-2 border-surface")}
                            style={{
                              height: `${(it.amount / heights[si]) * 100}%`,
                              background: "var(--series-1)",
                              opacity: dim ? 0.25 : 1,
                              filter: hovered ? "brightness(0.78)" : undefined,
                            }}
                            onMouseMove={(e) => setHover({ item: it, x: e.clientX, y: e.clientY, running: r, tagTotal: s.total })}
                          />
                        );
                      })}
                    </span>
                  </button>
                );
              })}
            </div>
            {/* labels */}
            <div className="flex gap-1.5 px-1 pt-2">
              {stacks.map((s) => (
                <button
                  key={s.category_id}
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    setSelected(s.category_id);
                    setPlace(null);
                  }}
                  className={clsx("min-w-[46px] flex-1 cursor-pointer text-center leading-tight", s.category_id === selected ? "text-ink" : "text-ink-2 hover:text-ink")}
                >
                  <div className="text-sm">{s.icon}</div>
                  <div className={clsx("line-clamp-2 text-[11px] break-words", s.category_id === selected && "font-semibold")}>{s.category}</div>
                  <div className="tabular mt-0.5 text-[11px] text-ink-3">{money(s.total, { cents: false })}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {hover && (
        <div
          className="pointer-events-none fixed z-50 w-60 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
          style={{ left: Math.min(hover.x + 14, window.innerWidth - 256), top: Math.max(8, hover.y - 96) }}
          role="tooltip"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="font-semibold">{hover.item.merchant}</span>
            <span className="tabular font-semibold">{money(hover.item.amount)}</span>
          </div>
          <div className="text-ink-2">{fmtDate(hover.item.date, { weekday: "short", month: "short", day: "numeric" })}</div>
          {hover.item.item && <div className="mt-0.5 truncate text-ink-2">{hover.item.item}</div>}
          <div className="mt-1.5 border-t border-line pt-1 text-ink-3">
            Running total for {hover.item.category}: <span className="tabular text-ink-2">{money(hover.running)}</span> of {money(hover.tagTotal)}
          </div>
        </div>
      )}

      {sel && <TagDetail stack={sel} view={view} monthTotal={monthTotal} place={place} setPlace={setPlace} />}
    </div>
  );
}

function TagDetail({
  stack,
  view,
  monthTotal,
  place,
  setPlace,
}: {
  stack: TagStack;
  view: "expenses" | "revenue";
  monthTotal: number;
  place: string | null;
  setPlace: (p: string | null) => void;
}) {
  const places = useMemo(() => placeTotals(stack.items), [stack]);
  const maxPlace = Math.max(...places.map((p) => p.total), 0.01);
  const biggest = stack.items.reduce((b, i) => (i.amount > b.amount ? i : b), stack.items[0]);
  const month = stack.items[0]?.date.slice(0, 7);
  const isExp = view === "expenses";
  let running = 0;
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="text-base font-semibold">
          <span className="mr-1.5">{stack.icon}</span>
          {stack.category}
          <span className="tabular ml-2 font-semibold">{money(stack.total)}</span>
          <span className="ml-2 text-sm font-normal text-ink-3">
            {stack.count} {stack.count === 1 ? "item" : "items"}
            {monthTotal > 0 && ` · ${Math.round((stack.total / monthTotal) * 100)}% of the month`}
          </span>
        </h3>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-ink-2">
            Biggest: <b className="text-ink">{biggest.merchant}</b> {money(biggest.amount)} on {fmtDate(biggest.date)}
          </span>
          <Link href={`/transactions?view=${view}&category=${stack.category_id}&month=${month}`} className="text-xs font-medium text-accent hover:underline">
            Open in {isExp ? "Expenses" : "Revenue"} table →
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <h4 className="mb-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">By place</h4>
          <ul className="flex flex-col gap-0.5" onMouseLeave={() => setPlace(null)}>
            {places.map((p) => {
              const key = p.merchant.trim().toLowerCase();
              return (
                <li
                  key={key}
                  onMouseEnter={() => setPlace(key)}
                  className={clsx("rounded-lg px-2 py-1.5", place === key && "bg-hover")}
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium">{p.merchant}</span>
                    <span className="tabular shrink-0 font-medium">{money(p.total)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-muted">
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, (p.total / maxPlace) * 100)}%`, background: "var(--series-1)" }} />
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-3">
                    {p.count === 1 ? fmtDate(p.first) : `${p.count} times · ${fmtDate(p.first)} – ${fmtDate(p.last)}`}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11px] text-ink-3">Hover a place to light up its blocks in the chart.</p>
        </div>

        <div className="min-w-0">
          <h4 className="mb-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">Every {isExp ? "purchase" : "payment"}, oldest first</h4>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-3">
                  <th className="py-1.5 pr-3 font-medium">Date</th>
                  <th className="py-1.5 pr-3 font-medium">{isExp ? "Item" : "What for"}</th>
                  <th className="py-1.5 pr-3 font-medium">{isExp ? "Where" : "From"}</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Amount</th>
                  <th className="py-1.5 text-right font-medium">Running</th>
                </tr>
              </thead>
              <tbody>
                {stack.items.map((it) => {
                  running += it.amount;
                  const key = it.merchant.trim().toLowerCase();
                  return (
                    <tr
                      key={it.id}
                      className={clsx("border-b border-line last:border-b-0", place === key && "bg-hover", it.id === biggest.id && "font-semibold")}
                    >
                      <td className="tabular py-1.5 pr-3 whitespace-nowrap text-ink-2">{fmtDate(it.date)}</td>
                      <td className="max-w-52 truncate py-1.5 pr-3" title={it.item ?? undefined}>
                        {it.item ?? <span className="text-ink-3">{it.merchant}</span>}
                      </td>
                      <td className="max-w-44 truncate py-1.5 pr-3 text-ink-2">{it.merchant}</td>
                      <td className={clsx("tabular py-1.5 pr-3 text-right whitespace-nowrap", it.amount < 0 && "text-pos")}>{money(it.amount)}</td>
                      <td className="tabular py-1.5 text-right whitespace-nowrap text-ink-3">{money(running)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
