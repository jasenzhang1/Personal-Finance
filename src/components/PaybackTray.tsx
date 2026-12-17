"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { GripVertical, HandCoins, Search, X } from "lucide-react";
import type { UnlinkedPayback } from "@/lib/queries";
import { fmtDate, money, today } from "@/lib/format";
import { input } from "./ui";

/**
 * Reimbursements you labeled but haven't tied to a purchase yet, docked beside the Expenses table.
 * Drag one onto the purchase it pays back, or click it and then click the purchase.
 */
export function PaybackTray({
  paybacks,
  held,
  onHold,
  onDragStart,
  onDragEnd,
  onClose,
  target = "purchase",
}: {
  paybacks: UnlinkedPayback[];
  held: number | null;
  onHold: (id: number | null) => void;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
  onClose?: () => void;
  /** What you drop it on, for the hints. */
  target?: string;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/[$,]/g, "");
    if (!s) return paybacks;
    return paybacks.filter((p) => `${p.payer} ${p.name} ${p.merchant ?? ""} ${p.notes ?? ""} ${p.remaining.toFixed(2)}`.toLowerCase().includes(s));
  }, [paybacks, q]);
  const total = paybacks.reduce((s, p) => s + p.remaining, 0);
  const year = today().slice(0, 4);

  return (
    <aside
      aria-label="Reimbursements to link"
      className="flex max-h-[24rem] flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]"
    >
      <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <HandCoins size={15} /> Reimbursements to link
          </div>
          <div className="text-xs text-ink-3">
            {paybacks.length ? `${paybacks.length} · ${money(total)}` : "All linked"}
          </div>
        </div>
        {onClose && (
          <button className="rounded p-1 text-ink-3 hover:bg-muted hover:text-ink" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        )}
      </div>

      {held !== null ? (
        <div className="border-b border-line bg-accent-soft px-4 py-2 text-xs">
          Drop it on (or click) the {target} it pays back.{" "}
          <button className="underline underline-offset-2" onClick={() => onHold(null)}>
            Cancel
          </button>
        </div>
      ) : (
        paybacks.length > 0 && <p className="px-4 pt-2.5 text-xs text-ink-3">Drag one onto the {target} it pays back, or click it and then click the {target}.</p>
      )}

      {paybacks.length > 5 && (
        <div className="relative px-3 pt-2.5">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-5.5 mt-1 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Who, note or amount" aria-label="Search reimbursements" className={clsx(input, "py-1.5 pl-8 text-xs")} />
        </div>
      )}

      {paybacks.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-ink-3">
          Nothing waiting. In Revenue, hover money that came in and click &ldquo;Reimbursement&rdquo; to label it, then come back here to link it.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5 overflow-y-auto p-3">
          {shown.map((p) => (
            <li
              key={p.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "link";
                e.dataTransfer.setData("text/plain", `${p.payer} ${money(p.remaining)}`);
                onDragStart(p.id);
              }}
              onDragEnd={onDragEnd}
              onClick={() => onHold(held === p.id ? null : p.id)}
              title={p.name}
              className={clsx(
                "group flex cursor-grab items-center gap-2 rounded-xl border px-2.5 py-2 text-sm select-none active:cursor-grabbing",
                held === p.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong hover:bg-hover",
              )}
            >
              <GripVertical size={14} className="shrink-0 text-ink-3" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{p.payer}</span>
                  <span className="tabular shrink-0 font-medium text-pos">{money(p.remaining)}</span>
                </div>
                <div className="truncate text-xs text-ink-3">
                  {fmtDate(p.date, { month: "short", day: "numeric", year: p.date.slice(0, 4) !== year ? "numeric" : undefined })}
                  {p.notes ? ` · ${p.notes}` : ""}
                  {p.matched_in > 0 ? ` · ${money(p.matched_in)} already linked` : ""}
                </div>
              </div>
            </li>
          ))}
          {shown.length === 0 && <li className="py-4 text-center text-xs text-ink-3">No match for &ldquo;{q}&rdquo;</li>}
        </ul>
      )}
    </aside>
  );
}
