"use client";

import clsx from "clsx";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ChevronRight, CornerDownRight, Search, Users, X } from "lucide-react";
import type { Category, Claim, Txn, TxnFilter, TxnView } from "@/lib/queries";
import { fmtDate, money, monthLabel, shiftMonth, today, ym } from "@/lib/format";
import { setCategory, setMerchant, setNotes } from "@/app/actions";
import { Amount, Badge, input, select } from "./ui";
import { ClaimBadge, rollup } from "./ClaimStatus";
import { TxnDrawer } from "./TxnDrawer";
import { TagSelect, tagSections } from "./Tags";
import { InlineEdit } from "./InlineEdit";
import { OwedFlag } from "./OwedFlag";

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
  { key: "other", label: "Transfers & investing" },
  { key: "all", label: "Everything" },
  { key: "hidden", label: "Hidden" },
];

const CHIPS = [
  { key: "shared", label: "Split with friends" },
  { key: "unlinked", label: "Paybacks to link" },
  { key: "uncategorized", label: "Needs a tag" },
] as const;

/** A payment linked to a purchase, shown folded under that purchase. */
type Child = { txn_id: number; date: string; name: string; amount: number; person: string };
const GRID = "md:grid-cols-[6.5rem_minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem]";

type SortKey = "date" | "amount";
const PAGE = 100;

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
  // Switching table, filter or search starts fresh: nothing opens by itself in the new view.
  const go = (patch: Record<string, string | number | undefined>) => {
    setOpenId(undefined);
    router.replace(params(patch));
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => go({ q }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const claimsByTxn = useMemo(() => {
    const m = new Map<number, Claim[]>();
    claims.forEach((c) => m.set(c.expense_txn_id, [...(m.get(c.expense_txn_id) ?? []), c]));
    return m;
  }, [claims]);
  const paidBackBy = useMemo(() => {
    const m = new Map<number, { person: string; expense: string; date: string }[]>();
    claims.forEach((c) =>
      c.payments.forEach((p) => m.set(p.txn_id, [...(m.get(p.txn_id) ?? []), { person: c.person, expense: c.expense_name, date: c.expense_date }])),
    );
    return m;
  }, [claims]);

  // Paybacks linked to a purchase in this table fold under it (click the arrow to see them).
  const { childrenOf, folded } = useMemo(() => {
    const inTable = new Set(txns.map((t) => t.id));
    const childrenOf = new Map<number, Child[]>();
    const outside = new Set<number>();
    for (const c of claims) {
      for (const p of c.payments) {
        if (inTable.has(c.expense_txn_id)) {
          childrenOf.set(c.expense_txn_id, [...(childrenOf.get(c.expense_txn_id) ?? []), { ...p, person: c.person }]);
        } else outside.add(p.txn_id);
      }
    }
    // A payment folds away only if all of it went to purchases shown here.
    const folded = new Set(txns.filter((t) => t.matched_in > 0 && t.amount - t.matched_in < 0.005 && paidBackBy.has(t.id) && !outside.has(t.id)).map((t) => t.id));
    childrenOf.forEach((list) => list.sort((x, y) => x.date.localeCompare(y.date)));
    return { childrenOf, folded };
  }, [txns, claims, paidBackBy]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // In the Expenses table money spent shows as a positive amount (a refund or payback is negative),
  // like a spending log. Revenue is positive. The other tables keep +/- signs.
  const shown = (t: Txn) => (view === "expenses" ? -t.amount : t.amount);
  const back = (id: number) => (childrenOf.get(id) ?? []).reduce((s, c) => s + c.amount, 0);

  const rows = useMemo(() => {
    const r = txns.filter((t) => !folded.has(t.id));
    const key = (t: Txn) => shown(t) - (view === "expenses" ? back(t.id) : -back(t.id));
    if (sort.key === "amount") r.sort((a, b) => (key(a) - key(b)) * sort.dir || (a.date < b.date ? 1 : -1));
    else if (sort.dir === 1) r.reverse();
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, sort, view, folded, childrenOf]);

  const totals = useMemo(() => {
    let spent = 0;
    let owed = 0;
    let paidBack = 0;
    let unlinked = 0;
    let unlinkedCount = 0;
    let total = 0;
    let inflow = 0;
    let outflow = 0;
    for (const t of txns) {
      total += shown(t);
      if (t.kind === "expense") {
        spent += -t.amount;
        owed += t.owed;
        paidBack += back(t.id);
      }
      if (t.kind === "reimbursement" && t.amount - t.matched_in > 0.005) {
        unlinked += t.amount - t.matched_in;
        unlinkedCount++;
      }
      if (t.amount > 0) inflow += t.amount;
      else outflow += -t.amount;
    }
    return { spent, owed, paidBack, unlinked, unlinkedCount, total, inflow, outflow };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, view, childrenOf]);

  // Draw the table 100 rows at a time and add more as you scroll: totals still use every row.
  const [limit, setLimit] = useState(PAGE);
  const sentinel = useRef<HTMLLIElement>(null);
  useEffect(() => setLimit(PAGE), [txns, view, sort]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setLimit((n) => n + PAGE), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [limit, rows.length]);
  const visibleRows = rows.length > limit ? rows.slice(0, limit) : rows;

  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(ym(today()), -i));
  const open = txns.find((t) => t.id === openId);
  // If the open transaction leaves this table (hidden or retagged from its drawer), the drawer
  // closes for good instead of popping back up later in a table that has it.
  const wasShown = useRef(false);
  useEffect(() => {
    if (open) wasShown.current = true;
    else if (openId !== undefined && wasShown.current) setOpenId(undefined);
    if (openId === undefined) wasShown.current = false;
  }, [open, openId]);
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
                onClick={() => go({ view: v.key, category: undefined })}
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
                onClick={() => go({ type: filter.type === c.key ? undefined : c.key })}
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
          <select aria-label="Month" className={select} value={filter.month ?? ""} onChange={(e) => go({ month: e.target.value || undefined })}>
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
            onChange={(e) => go({ category: e.target.value || undefined })}
          >
            <option value="">All tags</option>
            {tagSections(tagOptions).map((s) => (
              <optgroup key={s.key} label={s.label}>
                {s.tags.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            aria-label="Account"
            className={select}
            value={filter.account ?? ""}
            onChange={(e) => go({ account: e.target.value || undefined })}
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
                Spent <b className="tabular font-semibold text-ink">{money(totals.spent)}</b>
              </span>
              {totals.paidBack > 0.004 && (
                <span>
                  Paid back <b className="tabular font-semibold text-pos">{money(-totals.paidBack)}</b>
                </span>
              )}
              {totals.owed - totals.paidBack > 0.004 && (
                <span>
                  Still owed <b className="tabular font-semibold text-ink">{money(totals.owed - totals.paidBack)}</b>
                </span>
              )}
              {totals.owed > 0.004 && (
                <span>
                  Your share <b className="tabular font-semibold text-ink">{money(totals.spent - totals.owed)}</b>
                </span>
              )}
              {totals.unlinkedCount > 0 && filter.type !== "unlinked" && (
                <button className="text-ink-2 underline decoration-dotted underline-offset-2 hover:text-ink" onClick={() => go({ type: "unlinked" })}>
                  {money(totals.unlinked)} in {totals.unlinkedCount} payback{totals.unlinkedCount === 1 ? "" : "s"} not linked to a purchase yet
                </button>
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
          <span>{view === "revenue" ? "What for" : "Item"}</span>
          <span>{view === "revenue" ? "From" : "Where"}</span>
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
          {visibleRows.map((t) => {
            const cs = claimsByTxn.get(t.id);
            const status = cs ? rollup(cs.map((c) => c.status)) : null;
            const owedLeft = cs?.reduce((s, c) => s + c.remaining, 0) ?? 0;
            const from = paidBackBy.get(t.id);
            const kids = childrenOf.get(t.id);
            const isOpen = expanded.has(t.id);
            const amt = shown(t);
            const got = back(t.id);
            const net = view === "expenses" ? amt - got : amt + got;
            const date = fmtDate(t.date, { month: "short", day: "numeric", year: showYear(t.date) ? "numeric" : undefined });
            return (
              <li key={t.id} className="border-b border-line last:border-b-0">
                <div
                  className={clsx(
                    "group grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-2.5 hover:bg-hover",
                    GRID,
                    openId === t.id && "bg-hover",
                  )}
                  onClick={() => setOpenId(t.id)}
                >
                  <div className="tabular hidden items-center gap-1 text-sm text-ink-2 md:flex">
                    {kids ? (
                      <button
                        className="-ml-2 rounded p-0.5 text-ink-3 hover:bg-muted hover:text-ink"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? "Hide paybacks" : "Show paybacks"}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(t.id);
                        }}
                      >
                        <ChevronRight size={14} className={clsx("transition-transform", isOpen && "rotate-90")} />
                      </button>
                    ) : null}
                    {date}
                  </div>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-sm">{t.icon ?? "❔"}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {/* What it was for (your note) leads; with no note yet, the place stands in, dimmed. */}
                        <InlineEdit
                          value={t.notes}
                          placeholder={t.merchant ?? t.name}
                          label="Item"
                          className={t.notes ? "font-medium" : undefined}
                          onSave={(v) => setNotes(t.id, v)}
                        />
                        {t.pending ? <Badge>Pending</Badge> : null}
                      </div>
                      <div className="truncate text-xs text-ink-3 md:hidden">
                        {date} · {t.notes ? `${t.merchant ?? t.name} · ` : ""}
                        {t.category ?? "Uncategorized"}
                      </div>
                    </div>
                  </div>
                  <div className="hidden min-w-0 text-ink-2 md:block">
                    <InlineEdit value={t.merchant} placeholder={t.name} label="Where" dimWhenEmpty={false} onSave={(v) => setMerchant(t.id, v)} />
                  </div>
                  <div className="hidden min-w-0 md:block" onClick={(e) => e.stopPropagation()}>
                    <TagSelect txn={t} categories={categories} onChange={(id) => start(() => void setCategory(t.id, id))} />
                  </div>
                  <div className="hidden truncate text-xs text-ink-2 md:block">
                    {t.institution} · {t.account_name}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {kids && !isOpen ? (
                      <>
                        <span className={clsx("tabular text-sm font-medium whitespace-nowrap", view === "expenses" && net < 0 && "text-pos")}>
                          {view === "expenses" ? money(net) : <Amount value={net} />}
                        </span>
                        <button
                          className="tabular text-[11px] whitespace-nowrap text-ink-3 hover:text-ink"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(t.id);
                          }}
                        >
                          {money(Math.abs(amt))} − {money(got)} back
                        </button>
                      </>
                    ) : view === "expenses" ? (
                      <span className={clsx("tabular text-sm font-medium whitespace-nowrap", amt < 0 && "text-pos")}>{money(amt)}</span>
                    ) : view === "revenue" ? (
                      <span className={clsx("tabular text-sm font-medium whitespace-nowrap", amt > 0 && "text-pos")}>{money(amt)}</span>
                    ) : (
                      <Amount value={t.amount} className="text-sm font-medium" />
                    )}
                    {status && status !== "resolved" && (
                      <ClaimBadge status={status} label={status === "forgiven" ? "Forgiven" : `${money(owedLeft)} owed`} />
                    )}
                    {status === "resolved" && !kids && <ClaimBadge status={status} label="Paid back" />}
                    {from && (
                      <Badge tone="good">
                        <Users size={11} /> Pays back {from.map((x) => x.expense).filter((v, i, a) => a.indexOf(v) === i).join(", ")}
                      </Badge>
                    )}
                    {/* A purchase nobody owes you for yet: flag it as owed back, right from the table. */}
                    {!cs && t.amount < 0 && t.kind === "expense" && view !== "hidden" && (
                      <OwedFlag txnId={t.id} left={-t.amount} people={people} className="md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100" />
                    )}
                    {t.kind === "reimbursement" && t.amount - t.matched_in > 0.005 && (
                      <Badge tone="warn">{t.matched_in > 0 ? `${money(t.amount - t.matched_in)} not linked` : "Link to a purchase"}</Badge>
                    )}
                  </div>
                </div>
                {kids && isOpen && (
                  <ul className="border-t border-dashed border-line bg-surface-2/60">
                    {kids.map((k) => (
                      <li
                        key={`${k.txn_id}-${k.person}`}
                        className={clsx("grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 px-5 py-2 text-sm hover:bg-hover", GRID)}
                        onClick={() => (txns.some((x) => x.id === k.txn_id) ? setOpenId(k.txn_id) : router.push(`/transactions?view=all&open=${k.txn_id}`))}
                      >
                        <div className="tabular hidden pl-5 text-ink-2 md:block">
                          {fmtDate(k.date, { month: "short", day: "numeric", year: showYear(k.date) ? "numeric" : undefined })}
                        </div>
                        <div className="flex min-w-0 items-center gap-2 pl-3">
                          <CornerDownRight size={14} className="shrink-0 text-ink-3" />
                          <span className="truncate">Paid back by {k.person}</span>
                        </div>
                        <div className="hidden min-w-0 truncate text-ink-3 md:block">{k.name}</div>
                        <div className="hidden md:block" />
                        <div className="hidden md:block" />
                        <span className="tabular text-right font-medium whitespace-nowrap text-pos">{money(view === "expenses" ? -k.amount : k.amount)}</span>
                      </li>
                    ))}
                    <li className={clsx("grid grid-cols-[1fr_auto] items-center gap-x-4 px-5 py-2 text-sm", GRID)}>
                      <div className="hidden md:block" />
                      <div className="pl-3 font-medium text-ink-2 md:col-span-4">You paid</div>
                      <span className="tabular text-right font-semibold whitespace-nowrap">{money(view === "expenses" ? net : -net)}</span>
                    </li>
                  </ul>
                )}
              </li>
            );
          })}
          {rows.length > limit && (
            <li ref={sentinel} className="px-5 py-4 text-center text-xs text-ink-3">
              <button onClick={() => setLimit((n) => n + PAGE)} className="hover:text-ink">
                Showing {limit} of {rows.length}. Scroll or click for more
              </button>
            </li>
          )}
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
