import Link from "next/link";
import { money } from "@/lib/format";

export function CategoryBars({
  rows,
  total,
  hrefFor,
  limit,
}: {
  rows: { key: string | number; icon: string; label: string; amount: number; sub?: string }[];
  total: number;
  hrefFor?: (key: string | number) => string;
  limit?: number;
}) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const max = Math.max(...shown.map((r) => r.amount), 1);
  return (
    <ul className="flex flex-col">
      {shown.map((r) => {
        const share = total > 0 ? r.amount / total : 0;
        const inner = (
          <div className="group -mx-2 rounded-lg px-2 py-2 hover:bg-hover" title={`${r.label}: ${money(r.amount)} (${(share * 100).toFixed(1)}% of total)`}>
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-base">{r.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{r.label}</span>
                  <span className="tabular font-medium">{money(r.amount)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-track">
                    <div className="h-full rounded-full bg-s1" style={{ width: `${(r.amount / max) * 100}%` }} />
                  </div>
                  <span className="tabular w-10 text-right text-[11px] text-ink-3">{(share * 100).toFixed(0)}%</span>
                </div>
                {r.sub && <div className="mt-0.5 text-[11px] text-ink-3">{r.sub}</div>}
              </div>
            </div>
          </div>
        );
        return <li key={r.key}>{hrefFor ? <Link href={hrefFor(r.key)}>{inner}</Link> : inner}</li>;
      })}
    </ul>
  );
}
