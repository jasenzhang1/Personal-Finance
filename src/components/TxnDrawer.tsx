"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Eye, EyeOff, Plus, Trash2, X } from "lucide-react";
import type { Category, Claim, Txn } from "@/lib/queries";
import { fmtDate, money } from "@/lib/format";
import { SOMEONE, splitEvenly } from "@/lib/reimbursement-logic";
import type { PurchaseCandidate } from "@/lib/paybacks";
import {
  closeReimbursement,
  deleteClaim,
  findPurchases,
  linkPaymentToPurchase,
  matchPayment,
  setCategory,
  setClaimStatus,
  setMerchant,
  setHidden,
  setNotes,
  splitTransaction,
  unmatchPayment,
} from "@/app/actions";
import { Amount, Avatar, Badge, btn, input } from "./ui";
import { ClaimBadge } from "./ClaimStatus";
import { TagSelect } from "./Tags";
import { BankDetails } from "./BankDetails";

type Props = {
  txn: Txn;
  categories: Category[];
  people: string[];
  claims: Claim[];
  allClaims: Claim[];
  onClose: () => void;
};

export function TxnDrawer({ txn, categories, people, claims, allClaims, onClose }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [applyAll, setApplyAll] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error ?? "Something went wrong" });
      router.refresh();
    });

  const isExpense = txn.amount < 0 && txn.kind !== "transfer";
  const isIncoming = txn.amount > 0 && txn.kind !== "transfer";
  // Paychecks and the like don't need the payback finder open; everything else that comes in might be a payback.
  const likelyPayback = txn.kind === "reimbursement" || txn.kind === "expense" || ["Other Income", "Refunds", "Uncategorized"].includes(txn.category ?? "");
  const [showPayback, setShowPayback] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Transaction details">
      <div className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col overflow-y-auto bg-surface shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
          <span className="text-sm font-semibold">Transaction</span>
          <button onClick={onClose} className="rounded-lg p-1.5 hover:bg-hover" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-col gap-6 p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-muted text-2xl">{txn.icon}</span>
            <div className="min-w-0 flex-1">
              <input
                defaultValue={txn.merchant ?? txn.name}
                onBlur={(e) => e.target.value !== (txn.merchant ?? txn.name) && run(() => setMerchant(txn.id, e.target.value))}
                className="w-full rounded-md bg-transparent px-1 py-0.5 text-lg font-semibold hover:bg-hover focus:bg-hover focus:outline-none"
                aria-label="Merchant name"
              />
              <div className="px-1 text-xs text-ink-3">{txn.name}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-xl bg-surface-2 p-4 text-sm">
            <div>
              <div className="text-xs text-ink-3">Amount</div>
              <Amount value={txn.amount} className="text-xl font-semibold" />
            </div>
            <div>
              <div className="text-xs text-ink-3">Date</div>
              <div className="font-medium">
                {fmtDate(txn.date, { month: "short", day: "numeric", year: "numeric" })} {txn.pending ? <Badge>Pending</Badge> : null}
              </div>
            </div>
            <div className="col-span-2">
              <div className="text-xs text-ink-3">Account</div>
              <div className="font-medium">
                {txn.institution} · {txn.account_name}
              </div>
            </div>
          </div>

          <BankDetails txnId={txn.id} />

          <div>
            <div className="mb-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">Tag</div>
            <TagSelect txn={txn} categories={categories} onChange={(id) => run(() => setCategory(txn.id, id, { applyToMerchant: applyAll }))} />
            <label className="mt-2 flex items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
              Also apply to every transaction from {txn.merchant ?? txn.name} (creates a rule)
            </label>
            <button
              type="button"
              className={clsx(btn.ghost, "mt-2 -ml-2.5")}
              onClick={() => run(() => setHidden(txn.id, !txn.hidden))}
            >
              {txn.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
              {txn.hidden ? "Unhide: count it again" : "Hide from all tables and totals"}
            </button>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">Item · what it was for</div>
            <textarea
              defaultValue={txn.notes ?? ""}
              onBlur={(e) => e.target.value !== (txn.notes ?? "") && run(() => setNotes(txn.id, e.target.value))}
              rows={2}
              placeholder="What you bought, who you were with, which meal…"
              className={input}
            />
          </div>

          {isExpense && <SplitEditor txn={txn} claims={claims} people={people} run={run} pending={pending} />}
          {isIncoming &&
            (likelyPayback || showPayback ? (
              <PaybackPanel txn={txn} allClaims={allClaims} run={run} pending={pending} />
            ) : (
              <button className="self-start text-xs text-ink-2 underline decoration-dotted underline-offset-2 hover:text-ink" onClick={() => setShowPayback(true)}>
                Is this actually paying back a purchase?
              </button>
            ))}

          {msg && (
            <div className={clsx("rounded-lg px-3 py-2 text-sm", msg.ok ? "bg-good-bg text-good-ink" : "bg-bad-bg text-bad-ink")}>{msg.text}</div>
          )}
        </div>
      </div>
    </div>
  );
}

type Runner = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => void;

function SplitEditor({ txn, claims, people, run, pending }: { txn: Txn; claims: Claim[]; people: string[]; run: Runner; pending: boolean }) {
  const total = -txn.amount;
  const locked = claims.filter((c) => c.stored_status !== "open" || c.payments.length > 0);
  const editable = claims.filter((c) => !locked.includes(c));
  const [rows, setRows] = useState(editable.map((c) => ({ person: c.person, amount: c.amount.toFixed(2) })));
  const [note, setNote] = useState(claims[0]?.note ?? "");
  const [editing, setEditing] = useState(false);
  const lockedSum = locked.reduce((s, c) => s + (c.stored_status === "forgiven" ? 0 : c.amount), 0);
  const rowsSum = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const yourShare = total - lockedSum - rowsSum;

  const evenly = (list = rows) => {
    const shares = splitEvenly(total - lockedSum, list.length + 1);
    setRows(list.map((r, i) => ({ ...r, amount: shares[i + 1].toFixed(2) })));
  };
  const addPerson = (name = "") => {
    const next = [...rows, { person: name, amount: "" }];
    setEditing(true);
    evenly(next);
  };
  const suggestions = people.filter((p) => !rows.some((r) => r.person === p) && !locked.some((c) => c.person === p)).slice(0, 6);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold tracking-wide text-ink-2 uppercase">Split with friends</div>
        {claims.length > 0 && (
          <span className="text-xs text-ink-3">
            Your share <span className="tabular font-semibold text-ink">{money(Math.max(0, yourShare))}</span>
          </span>
        )}
      </div>

      {locked.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {locked.map((c) => (
            <ClaimRow key={c.id} c={c} run={run} />
          ))}
        </ul>
      )}

      {!editing && claims.length === 0 && (
        <div className="rounded-xl border border-dashed border-line-strong p-4">
          <p className="text-sm text-ink-2">Paid for someone else? Track what they owe you and it won&apos;t count as your spending.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {suggestions.map((p) => (
              <button key={p} onClick={() => addPerson(p)} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong py-1 pr-3 pl-1 text-xs font-medium hover:bg-hover">
                <Avatar name={p} size={20} /> {p}
              </button>
            ))}
            <button onClick={() => addPerson()} className="inline-flex items-center gap-1 rounded-full border border-line-strong px-3 py-1 text-xs font-medium hover:bg-hover">
              <Plus size={13} /> Someone new
            </button>
          </div>
        </div>
      )}

      {editing && (
        <div className="rounded-xl border border-line p-3">
          <datalist id="people-list">
            {people.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={i} className="flex items-center gap-2">
                <input
                  list="people-list"
                  value={r.person}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, person: e.target.value } : x)))}
                  placeholder="Friend's name"
                  className={clsx(input, "flex-1")}
                  aria-label="Friend's name"
                  autoFocus={!r.person}
                />
                <div className="relative w-28">
                  <span className="absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-ink-3">$</span>
                  <input
                    inputMode="decimal"
                    value={r.amount}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    className={clsx(input, "tabular pl-6 text-right")}
                    aria-label="Amount owed"
                  />
                </div>
                <button onClick={() => setRows(rows.filter((_, j) => j !== i))} className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink" aria-label="Remove">
                  <X size={15} />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <button onClick={() => addPerson()} className={btn.ghost}>
              <Plus size={14} /> Add person
            </button>
            <button onClick={() => evenly()} className={btn.ghost} disabled={!rows.length}>
              Split evenly (incl. me)
            </button>
            <button onClick={() => setRows(rows.map((r) => ({ ...r, amount: ((total - lockedSum) / Math.max(rows.length, 1)).toFixed(2) })))} className={btn.ghost} disabled={!rows.length}>
              They owe all of it
            </button>
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was it for? (optional)" className={clsx(input, "mt-2")} />
          <div className="mt-3 flex items-center justify-between">
            <span className={clsx("text-xs", yourShare < -0.005 ? "text-bad-ink" : "text-ink-3")}>
              {yourShare < -0.005 ? `Over by ${money(-yourShare)}` : `You pay ${money(yourShare)} of ${money(total)}`}
            </span>
            <button
              className={btn.primary}
              disabled={pending || yourShare < -0.005}
              onClick={() => {
                run(() => splitTransaction(txn.id, rows.map((r) => ({ person: r.person, amount: Number(r.amount) || 0 })), note));
                setEditing(false);
              }}
            >
              Save split
            </button>
          </div>
        </div>
      )}

      {!editing && editable.length > 0 && (
        <ul className="flex flex-col gap-2">
          {editable.map((c) => (
            <ClaimRow key={c.id} c={c} run={run} />
          ))}
        </ul>
      )}

      {!editing && claims.length > 0 && (
        <button
          onClick={() => {
            setRows(editable.map((c) => ({ person: c.person, amount: c.amount.toFixed(2) })));
            setEditing(true);
          }}
          className={clsx(btn.ghost, "mt-1 text-xs")}
        >
          <Plus size={14} /> {editable.length ? "Edit split / add people" : "Add another person"}
        </button>
      )}
    </div>
  );
}

function ClaimRow({ c, run }: { c: Claim; run: Runner }) {
  return (
    <li className="rounded-lg bg-surface-2 p-3">
      <div className="flex items-center gap-2.5">
        <Avatar name={c.person} size={26} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{c.person === SOMEONE && c.payments.length ? "Shared" : c.person}</div>
          <div className="text-xs text-ink-3">
            {c.full_amount != null
              ? `${money(c.amount)} of ${money(c.full_amount)} back · ${money(c.full_amount - c.amount)} is your share`
              : c.received > 0
                ? `${money(c.received)} of ${money(c.amount)} back`
                : `owes ${money(c.amount)}`}
          </div>
        </div>
        <ClaimBadge status={c.status} />
      </div>
      {c.payments.length > 0 && (
        <ul className="mt-2 border-t border-line pt-2 text-xs text-ink-2">
          {c.payments.map((p) => (
            <li key={p.txn_id} className="flex justify-between">
              <span>
                {fmtDate(p.date)} · {p.name} {p.notes && <span className="text-ink-3">“{p.notes}”</span>}
              </span>
              <span className="tabular text-pos">+{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        {(c.status === "outstanding" || c.status === "partial") && (
          <>
            {c.received > 0 && (
              <button className={clsx(btn.secondary, "px-2.5 py-1.5 text-xs")} onClick={() => run(() => closeReimbursement(c.id))}>
                Close: the {money(c.remaining)} left is my share
              </button>
            )}
            <button className={btn.ghost} onClick={() => run(() => setClaimStatus(c.id, "settled"))}>
              Mark paid (cash / other)
            </button>
            <button className={btn.ghost} onClick={() => run(() => setClaimStatus(c.id, "forgiven"))}>
              Forgive
            </button>
          </>
        )}
        {(c.stored_status === "settled" || c.stored_status === "forgiven") && (
          <button className={btn.ghost} onClick={() => run(() => setClaimStatus(c.id, "open"))}>
            Reopen
          </button>
        )}
        <button className={clsx(btn.ghost, "ml-auto")} onClick={() => run(() => deleteClaim(c.id))} aria-label="Remove">
          <Trash2 size={13} />
        </button>
      </div>
    </li>
  );
}

function PaybackPanel({ txn, allClaims, run, pending }: { txn: Txn; allClaims: Claim[]; run: Runner; pending: boolean }) {
  const matched = allClaims.filter((c) => c.payments.some((p) => p.txn_id === txn.id));
  const left = Math.round((txn.amount - txn.matched_in) * 100) / 100;
  const text = `${txn.name} ${txn.merchant ?? ""} ${txn.notes ?? ""}`.toLowerCase();
  // Friends you split something with who haven't paid yet: the most likely match.
  const owing = useMemo(
    () =>
      allClaims
        .filter((c) => (c.status === "outstanding" || c.status === "partial") && !matched.includes(c))
        .map((c) => {
          const names = [c.person, ...c.aliases.split(",")].map((n) => n.trim().toLowerCase()).filter(Boolean);
          const byName = names.some((n) => n.split(/\s+/).some((t) => t.length > 2 && text.includes(t)));
          const exact = Math.abs(c.remaining - left) < 0.01;
          return { c, rank: (byName ? 2 : 0) + (exact ? 1 : 0) };
        })
        .filter((x) => x.rank > 0)
        .sort((a, b) => b.rank - a.rank || b.c.expense_date.localeCompare(a.c.expense_date))
        .slice(0, 4),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allClaims, txn.id],
  );
  const [payer, setPayer] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<PurchaseCandidate[] | null>(null);
  useEffect(() => {
    if (left <= 0.005) return;
    let live = true;
    const t = setTimeout(
      () =>
        void findPurchases(txn.id, q).then((r) => {
          if (!live) return;
          setFound(r.candidates);
          setPayer((p) => p || r.payer);
        }),
      q ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [txn.id, q, left]);

  return (
    <div>
      <div className="mb-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">What does this pay back?</div>
      {matched.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {matched.map((c) => {
            const p = c.payments.find((x) => x.txn_id === txn.id)!;
            return (
              <li key={c.id} className="flex items-center gap-2.5 rounded-lg bg-good-bg p-3 text-sm text-good-ink">
                <Avatar name={c.person} size={24} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {money(p.amount)} from {c.person} pays back {c.expense_name}
                  </div>
                  <div className="text-xs opacity-80">
                    {fmtDate(c.expense_date)} · {money(-c.expense_amount)}
                  </div>
                </div>
                <button className="rounded-md px-2 py-1 text-xs hover:bg-black/5" disabled={pending} onClick={() => run(() => unmatchPayment(c.id, txn.id))}>
                  Unlink
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {left > 0.005 ? (
        <>
          <p className="mb-2 text-xs text-ink-3">
            {matched.length ? `${money(left)} of this isn't linked yet. ` : ""}A friend&apos;s payback, a work reimbursement or a refund lowers what the purchase cost
            you. Link it and it folds under that purchase in Expenses.
          </p>
          {owing.length > 0 && (
            <ul className="mb-3 flex flex-col gap-1.5">
              {owing.map(({ c }) => (
                <li key={c.id} className="flex items-center gap-2.5 rounded-lg border border-line p-2.5 text-sm">
                  <Avatar name={c.person} size={24} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {c.person} owes you for {c.expense_name}
                    </div>
                    <div className="text-xs text-ink-3">
                      {fmtDate(c.expense_date)} · {money(c.remaining)} left <Badge tone="info">Likely match</Badge>
                    </div>
                  </div>
                  <button className={btn.secondary} disabled={pending} onClick={() => run(() => matchPayment(c.id, txn.id))}>
                    Link
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mb-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2 text-sm">
            <label htmlFor="payer" className="text-xs text-ink-2">
              Paid back by
            </label>
            <input id="payer" className={input} value={payer} onChange={(e) => setPayer(e.target.value)} placeholder="Friend, employer or store" />
            <label htmlFor="find" className="text-xs text-ink-2">
              Purchase
            </label>
            <input id="find" className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search place, note or amount…" />
          </div>
          {found === null ? (
            <p className="text-xs text-ink-3">Looking for purchases…</p>
          ) : found.length === 0 ? (
            <p className="text-xs text-ink-3">No purchases match. Try another search.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {found.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5 rounded-lg border border-line p-2.5 text-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-xs">{p.icon ?? "❔"}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="truncate text-xs text-ink-3">
                      {fmtDate(p.date)} · {money(-p.amount)}
                      {p.room < -p.amount - 0.005 ? ` (${money(p.room)} not covered)` : ""}
                      {p.notes ? ` · ${p.notes}` : ""}
                    </div>
                    {p.why && <div className="text-[11px] text-info-ink">{p.why}</div>}
                  </div>
                  <button
                    className={btn.secondary}
                    disabled={pending || !payer.trim()}
                    onClick={() => run(() => linkPaymentToPurchase(txn.id, p.id, payer))}
                  >
                    Link
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        matched.length > 0 && <p className="text-xs text-ink-3">All of it is linked.</p>
      )}
    </div>
  );
}
