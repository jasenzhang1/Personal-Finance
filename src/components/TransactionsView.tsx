"use client";

import clsx from "clsx";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Search, Users, X } from "lucide-react";
import type { Category, Claim, Txn, TxnFilter } from "@/lib/queries";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";
import { setCategory } from "@/app/actions";
import { Amount, Badge, input, select } from "./ui";
import { ClaimBadge, rollup } from "./ClaimStatus";
import { TxnDrawer } from "./TxnDrawer";

type Props = {
  txns: Txn[];
  categories: Category[];
  accounts: { id: number; name: string; institution: string }[];
  people: string[];
  claims: Claim[];
  filter: TxnFilter & { open?: number };
};

const TYPES = [
  { key: "", label: "All" },
  { key: "out", label: "Money out" },
  { key: "in", label: "Money in" },
  { key: "shared", label: "Split with friends" },
  { key: "uncategorized", label: "Needs category" },
];

export function TransactionsView({ txns, categories, accounts, people, claims, filter }: Props) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(filter.q ?? "");
  const [openId, setOpenId] = useState<number | undefined>(filter.open);
  const [, start] = useTransition();
  const first = useRef(true);

  const params = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: filter.q, account: filter.account, category: filter.category, month: filter.month, type: filter.type, ...patch };
    Object.entries(merged).forEach(([k, v]) => v !== undefined && v !== "" && p.set(k, String(v)));
    return `${path}?${p.toString()}`;
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => router.replace(params({ q })), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const claimsByTxn = useMemo(() => {
    const m = new Map<number, Claim[]>();
    claims.forEach((c) => m.set(c.expense_txn_id, [...(m.get(c.expense_txn_id) ?? []), c]));
    return m;
  }, [claims]);
  const paidBackBy = useMemo(() => {
    const m = new Map<number, string[]>();
    claims.forEach((c) => c.payments.forEach((p) => m.set(p.txn_id, [...new Set([...(m.get(p.txn_id) ?? []), c.person])])));
    return m;
  }, [claims]);

  const groups = useMemo(() => {
    const g: { date: string; items: Txn[]; total: number }[] = [];
    for (const t of txns) {
      const last = g[g.length - 1];
      if (last && last.date === t.date) {
        last.items.push(t);
        last.total += t.amount;
      } else g.push({ date: t.date, items: [t], total: t.amount });
    }
    return g;
  }, [txns]);

  const totals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const t of txns) {
      if (t.kind === "transfer") continue;
      if (t.amount > 0) inflow += t.amount;
      else outflow += -t.amount;
    }
    return { inflow, outflow };
  }, [txns]);

  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(ym(today()), -i));
  const open = txns.find((t) => t.id === openId);
  const grouped = useMemo(() => {
    const m = new Map<string, Category[]>();
    categories.forEach((c) => m.set(c.group_name, [...(m.get(c.group_name) ?? []), c]));
    return [...m.entries()];
  }, [categories]);

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search merchant, note, category or amount…"
              className={clsx(input, "pl-9")}
              aria-label="Search transactions"
            />
          </div>
          <select
            aria-label="Account"
            className={select}
            value={filter.account ?? ""}
            onChange={(e) => router.replace(params({ account: e.target.value || undefined }))}
          >
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.institution} · {a.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Category"
            className={select}
            value={filter.category ?? ""}
            onChange={(e) => router.replace(params({ category: e.target.value || undefined }))}
          >
            <option value="">All categories</option>
            {grouped.map(([g, cs]) => (
              <optgroup key={g} label={g}>
                {cs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            aria-label="Month"
            className={select}
            value={filter.month ?? ""}
            onChange={(e) => router.replace(params({ month: e.target.value || undefined }))}
          >
            <option value="">All dates</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m, true)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-0.5 text-sm">
            {TYPES.map((t) => (
              <button
                key={t.key}
                onClick={() => router.replace(params({ type: t.key || undefined }))}
                className={clsx(
                  "rounded-md px-3 py-1.5 font-medium",
                  (filter.type ?? "") === t.key ? "bg-muted text-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4 text-sm text-ink-2">
            <span>{txns.length} transactions</span>
            <span>
              In <Amount value={totals.inflow} className="font-medium" />
            </span>
            <span>
              Out <span className="tabular font-medium text-ink">{money(totals.outflow)}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {groups.length === 0 && <div className="px-6 py-16 text-center text-sm text-ink-3">No transactions match these filters.</div>}
        {groups.map((g) => (
          <div key={g.date}>
            <div className="flex items-center justify-between border-b border-line bg-surface-2 px-5 py-2 text-xs font-medium text-ink-2">
              <span>{fmtDate(g.date, { weekday: "long", month: "long", day: "numeric", year: g.date.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>
            </div>
            <ul>
              {g.items.map((t) => {
                const cs = claimsByTxn.get(t.id);
                const status = cs ? rollup(cs.map((c) => c.status)) : null;
                const owedLeft = cs?.reduce((s, c) => s + c.remaining, 0) ?? 0;
                const from = paidBackBy.get(t.id);
                return (
                  <li
                    key={t.id}
                    className={clsx(
                      "grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-line px-5 py-3 last:border-b-0 hover:bg-hover md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_9.5rem]",
                      openId === t.id && "bg-hover",
                    )}
                    onClick={() => setOpenId(t.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-base">{t.icon ?? "❔"}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{t.merchant ?? t.name}</span>
                          {t.pending ? <Badge>Pending</Badge> : null}
                        </div>
                        <div className="truncate text-xs text-ink-3">
                          {t.notes ? t.notes : t.name !== t.merchant ? t.name : t.account_name}
                        </div>
                      </div>
                    </div>
                    <div className="hidden min-w-0 md:block" onClick={(e) => e.stopPropagation()}>
                      <CategorySelect txn={t} grouped={grouped} onChange={(id) => start(() => void setCategory(t.id, id))} />
                    </div>
                    <div className="hidden truncate text-xs text-ink-2 md:block">
                      {t.institution} · {t.account_name}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Amount value={t.amount} className="text-sm font-medium" />
                      {status && (
                        <ClaimBadge
                          status={status}
                          label={status === "resolved" ? "Paid back" : status === "forgiven" ? "Forgiven" : `${money(owedLeft)} owed`}
                        />
                      )}
                      {from && (
                        <Badge tone="good">
                          <Users size={11} /> Payback · {from.join(", ")}
                        </Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {open && (
        <TxnDrawer
          key={open.id}
          txn={open}
          grouped={grouped}
          people={people}
          claims={claimsByTxn.get(open.id) ?? []}
          allClaims={claims}
          onClose={() => setOpenId(undefined)}
        />
      )}
      {openId && !open && (
        <button className="fixed right-6 bottom-6 rounded-full bg-ink px-4 py-2 text-sm text-page" onClick={() => setOpenId(undefined)}>
          <X size={14} className="mr-1 inline" /> Transaction not in this view
        </button>
      )}
    </div>
  );
}

export function CategorySelect({
  txn,
  grouped,
  onChange,
}: {
  txn: Pick<Txn, "category_id" | "icon" | "category">;
  grouped: [string, Category[]][];
  onChange: (id: number) => void;
}) {
  return (
    <label className="relative inline-flex max-w-full items-center">
      <span className="pointer-events-none inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium hover:border-line-strong">
        <span>{txn.icon}</span>
        <span className="truncate">{txn.category ?? "Uncategorized"}</span>
      </span>
      <select
        aria-label="Change category"
        className="absolute inset-0 cursor-pointer opacity-0"
        value={txn.category_id ?? ""}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {grouped.map(([g, cs]) => (
          <optgroup key={g} label={g}>
            {cs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
