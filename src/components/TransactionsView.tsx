"use client";

import clsx from "clsx";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Search, Users, X } from "lucide-react";
import type { Category, Claim, Txn, TxnFilter, TxnView } from "@/lib/queries";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";
import { setCategory } from "@/app/actions";
import { Amount, Badge, input, select } from "./ui";
import { ClaimBadge, rollup } from "./ClaimStatus";
import { TxnDrawer } from "./TxnDrawer";
import { TagSelect } from "./Tags";

type Props = {
  txns: Txn[];
  categories: Category[];
  accounts: { id: number; name: string; institution: string }[];
  people: string[];
  claims: Claim[];
  filter: TxnFilter & { open?: number; view: TxnView };
};

const VIEWS: { key: TxnView; label: string }[] = [
  { key: "expenses", label: "Expenses" },
  { key: "revenue", label: "Revenue" },
  { key: "other", label: "Transfers, paybacks & investing" },
  { key: "all", label: "Everything" },
  { key: "hidden", label: "Hidden" },
];

const CHIPS = [
  { key: "shared", label: "Split with friends" },
  { key: "uncategorized", label: "Needs a tag" },
] as const;

type SortKey = "date" | "amount";

export function TransactionsView({ txns, categories, accounts, people, claims, filter }: Props) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(filter.q ?? "");
  const [openId, setOpenId] = useState<number | undefined>(filter.open);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const [, start] = useTransition();
  const first = useRef(true);
  const view = filter.view;

  const params = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { view, q: filter.q, account: filter.account, category: filter.category, month: filter.month, type: filter.type, ...patch };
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

  // In the Expenses table money spent shows as a positive amount (a refund is negative),
  // like a spending log. Revenue is positive. The other tables keep +/- signs.
  const shown = (t: Txn) => (view === "expenses" ? -t.amount : t.amount);

  const rows = useMemo(() => {
    const r = [...txns];
    if (sort.key === "amount") r.sort((a, b) => (shown(a) - shown(b)) * sort.dir || (a.date < b.date ? 1 : -1));
    else if (sort.dir === 1) r.reverse();
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, sort, view]);

  const totals = useMemo(() => {
    let total = 0;
    let owed = 0;
    let inflow = 0;
    let outflow = 0;
    for (const t of txns) {
      total += shown(t);
      owed += t.owed;
      if (t.amount > 0) inflow += t.amount;
      else outflow += -t.amount;
    }
    return { total, owed, inflow, outflow };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, view]);

  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(ym(today()), -i));
  const open = txns.find((t) => t.id === openId);
  const tagOptions = categories.filter((c) => (view === "expenses" ? c.kind === "expense" : view === "revenue" ? c.kind === "income" : true));
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }));
  const SortIcon = ({ k }: { k: SortKey }) => (sort.key === k ? sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} /> : null);
  const showYear = (d: string) => d.slice(0, 4) !== today().slice(0, 4);

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-0.5 text-sm" role="tablist" aria-label="Table">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                role="tab"
                aria-selected={view === v.key}
                onClick={() => router.replace(params({ view: v.key, category: undefined }))}
                className={clsx("rounded-md px-3.5 py-1.5 font-medium", view === v.key ? "bg-muted text-ink" : "text-ink-2 hover:text-ink")}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CHIPS.map((c) => (
              <button
                key={c.key}
                onClick={() => router.replace(params({ type: filter.type === c.key ? undefined : c.key }))}
                className={clsx(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  filter.type === c.key ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2 hover:text-ink",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search place, note, tag or amount…"
              className={clsx(input, "pl-9")}
              aria-label="Search transactions"
            />
          </div>
          <select aria-label="Month" className={select} value={filter.month ?? ""} onChange={(e) => router.replace(params({ month: e.target.value || undefined }))}>
            <option value="">All dates</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m, true)}
              </option>
            ))}
          </select>
          <select
            aria-label="Tag"
            className={select}
            value={filter.category ?? ""}
            onChange={(e) => router.replace(params({ category: e.target.value || undefined }))}
          >
            <option value="">All tags</option>
            {tagOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.name}
              </option>
            ))}
          </select>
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
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2">
          <span>
            {txns.length} {txns.length === 1 ? "transaction" : "transactions"}
          </span>
          {view === "expenses" && (
            <>
              <span>
                Total spent <b className="tabular font-semibold text-ink">{money(totals.total)}</b>
              </span>
              {totals.owed > 0.004 && (
                <span>
                  Your share <b className="tabular font-semibold text-ink">{money(totals.total - totals.owed)}</b>{" "}
                  <span className="text-ink-3">({money(totals.owed)} owed back by friends)</span>
                </span>
              )}
            </>
          )}
          {view === "revenue" && (
            <span>
              Total received <b className="tabular font-semibold text-pos">{money(totals.total)}</b>
            </span>
          )}
          {view === "hidden" && <span className="text-ink-3">Hidden transactions aren&apos;t counted anywhere. Open one to bring it back.</span>}
          {(view === "other" || view === "all") && (
            <>
              <span>
                In <Amount value={totals.inflow} className="font-medium" />
              </span>
              <span>
                Out <span className="tabular font-medium text-ink">{money(totals.outflow)}</span>
              </span>
            </>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div
          className="hidden grid-cols-[6.5rem_minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem] gap-x-4 border-b border-line bg-surface-2 px-5 py-2 text-xs font-medium text-ink-2 md:grid"
          role="row"
        >
          <button className="flex items-center gap-1 text-left hover:text-ink" onClick={() => toggleSort("date")}>
            Date <SortIcon k="date" />
          </button>
          <span>{view === "revenue" ? "From" : "Where"}</span>
          <span>{view === "revenue" ? "What for" : "Item"}</span>
          <span>Tag</span>
          <span>Account</span>
          <button className="flex items-center justify-end gap-1 hover:text-ink" onClick={() => toggleSort("amount")}>
            <SortIcon k="amount" /> Amount
          </button>
        </div>

        {rows.length === 0 && (
          <div className="px-6 py-16 text-center text-sm text-ink-3">
            {view === "revenue" ? "No revenue matches these filters." : view === "expenses" ? "No expenses match these filters." : "No transactions match these filters."}
          </div>
        )}
        <ul>
          {rows.map((t) => {
            const cs = claimsByTxn.get(t.id);
            const status = cs ? rollup(cs.map((c) => c.status)) : null;
            const owedLeft = cs?.reduce((s, c) => s + c.remaining, 0) ?? 0;
            const from = paidBackBy.get(t.id);
            const amt = shown(t);
            return (
              <li
                key={t.id}
                className={clsx(
                  "grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-line px-5 py-2.5 last:border-b-0 hover:bg-hover md:grid-cols-[6.5rem_minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem]",
                  openId === t.id && "bg-hover",
                )}
                onClick={() => setOpenId(t.id)}
              >
                <div className="tabular hidden text-sm text-ink-2 md:block">
                  {fmtDate(t.date, { month: "short", day: "numeric", year: showYear(t.date) ? "numeric" : undefined })}
                </div>
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-sm">{t.icon ?? "❔"}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{t.merchant ?? t.name}</span>
                      {t.pending ? <Badge>Pending</Badge> : null}
                    </div>
                    <div className="truncate text-xs text-ink-3 md:hidden">
                      {fmtDate(t.date, { month: "short", day: "numeric", year: showYear(t.date) ? "numeric" : undefined })} · {t.category ?? "Uncategorized"}
                    </div>
                  </div>
                </div>
                <div className="hidden min-w-0 truncate text-sm text-ink-2 md:block" title={t.notes ?? t.name}>
                  {t.notes ? t.notes : t.name !== t.merchant ? <span className="text-ink-3">{t.name}</span> : <span className="text-ink-3">—</span>}
                </div>
                <div className="hidden min-w-0 md:block" onClick={(e) => e.stopPropagation()}>
                  <TagSelect txn={t} categories={categories} onChange={(id) => start(() => void setCategory(t.id, id))} />
                </div>
                <div className="hidden truncate text-xs text-ink-2 md:block">
                  {t.institution} · {t.account_name}
                </div>
                <div className="flex flex-col items-end gap-1">
                  {view === "expenses" ? (
                    <span className={clsx("tabular text-sm font-medium whitespace-nowrap", amt < 0 && "text-pos")}>{money(amt)}</span>
                  ) : view === "revenue" ? (
                    <span className={clsx("tabular text-sm font-medium whitespace-nowrap", amt > 0 && "text-pos")}>{money(amt)}</span>
                  ) : (
                    <Amount value={t.amount} className="text-sm font-medium" />
                  )}
                  {status && (
                    <ClaimBadge status={status} label={status === "resolved" ? "Paid back" : status === "forgiven" ? "Forgiven" : `${money(owedLeft)} owed`} />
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
      {txns.length >= (filter.limit ?? 1000) && (
        <p className="mt-3 text-center text-xs text-ink-3">Showing the latest {txns.length}. Pick a month or search to narrow it down.</p>
      )}

      {open && (
        <TxnDrawer
          key={open.id}
          txn={open}
          categories={categories}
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
