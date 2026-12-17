"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { ArrowRight, Check, ChevronDown, Copy, HelpCircle, Link2, Send, Sparkles, X } from "lucide-react";
import type { Claim, Txn, UnlinkedPayback } from "@/lib/queries";
import { likelyPaysBack, SOMEONE, type MatchSuggestion } from "@/lib/reimbursement-logic";
import { fmtDate, money } from "@/lib/format";
import { acceptSuggestions, autoMatchAll, closeReimbursement, matchPayment, setClaimStatus, unmatchPayment } from "@/app/actions";
import { Avatar, Badge, btn, Card, CardTitle, Empty, Progress, Stat } from "./ui";
import { ClaimBadge } from "./ClaimStatus";
import { PaybackTray } from "./PaybackTray";

type Payment = Txn & { remaining: number };
type Props = { claims: Claim[]; suggestions: MatchSuggestion[]; payments: Payment[]; paybacks: UnlinkedPayback[]; tab: string; person?: string };

/** Where a reimbursement being carried can be dropped: an open claim, and how likely it is the one. */
type Drop = { likely: string | null; over: boolean; onOver: () => void; onLeave: () => void; onDrop: () => void };

/** Why this reimbursement probably settles this open claim, or null. */
function likelyClaim(p: UnlinkedPayback, c: Claim): string | null {
  const names = (c.person === SOMEONE ? [] : [c.person, ...c.aliases.split(",")])
    .flatMap((n) => n.toLowerCase().split(/\s+/))
    .map((w) => w.replace(/^@/, ""))
    .filter((w) => w.length > 2);
  const sender = `${p.payer} ${p.name}`.toLowerCase();
  const fromThem = names.some((w) => sender.includes(w));
  const amount = likelyPaysBack(p, { date: c.expense_date, amount: c.expense_amount, room: c.remaining });
  if (fromThem && amount) return `from ${c.person}, ${amount}`;
  if (fromThem) return `from ${c.person}`;
  return amount;
}

export function ReimbursementsBoard({ claims, suggestions, payments, paybacks, tab, person }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setToast(r.ok ? r.message ?? "Saved" : r.error ?? "Error");
      setTimeout(() => setToast(null), 3500);
      router.refresh();
    });

  // A labeled reimbursement being dragged (or clicked, then dropped by clicking) onto an open claim.
  const [held, setHeld] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const carrying = held !== null ? paybacks.find((p) => p.id === held) : undefined;
  useEffect(() => {
    if (held === null) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setHeld(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [held]);
  const dropOn = (c: Claim): Drop | undefined => {
    if (!carrying || !(c.status === "outstanding" || c.status === "partial")) return undefined;
    const pay = carrying;
    return {
      likely: likelyClaim(pay, c),
      over: over === c.id,
      onOver: () => over !== c.id && setOver(c.id),
      onLeave: () => setOver((o) => (o === c.id ? null : o)),
      onDrop: () => {
        setHeld(null);
        setOver(null);
        run(() => matchPayment(c.id, pay.id));
      },
    };
  };

  const open = claims.filter((c) => c.status === "outstanding" || c.status === "partial");
  const unnamed = open.filter((c) => c.person === SOMEONE).length;
  const owed = open.reduce((s, c) => s + c.remaining, 0);
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const backRecently = claims.flatMap((c) => c.payments).filter((p) => p.date >= since).reduce((s, p) => s + p.amount, 0);
  const settledDays = claims
    .filter((c) => c.status === "resolved" && c.payments.length)
    .map((c) => (Date.parse(c.payments[c.payments.length - 1].date) - Date.parse(c.expense_date)) / 86_400_000);
  const avgDays = settledDays.length ? Math.round(settledDays.reduce((a, b) => a + b, 0) / settledDays.length) : null;
  const totalTracked = claims.filter((c) => c.status !== "forgiven").reduce((s, c) => s + c.amount, 0);
  const totalBack = claims.filter((c) => c.status !== "forgiven").reduce((s, c) => s + (c.status === "resolved" ? c.amount : c.received), 0);

  const people = useMemo(() => {
    const m = new Map<string, { name: string; owed: number; count: number; oldest: number; items: Claim[]; aliases: string }>();
    for (const c of open) {
      if (c.person === SOMEONE) continue;
      const p = m.get(c.person) ?? { name: c.person, owed: 0, count: 0, oldest: 0, items: [], aliases: c.aliases };
      p.owed += c.remaining;
      p.count++;
      p.oldest = Math.max(p.oldest, c.age_days);
      p.items.push(c);
      m.set(c.person, p);
    }
    return [...m.values()].sort((a, b) => b.owed - a.owed);
  }, [open]);

  const claimById = new Map(claims.map((c) => [c.id, c]));
  const payById = new Map(payments.map((p) => [p.id, p]));
  const shownSuggestions = suggestions.filter((s) => !dismissed.has(`${s.claimId}-${s.paymentId}`) && payById.has(s.paymentId));
  const suggestedPayIds = new Set(shownSuggestions.map((s) => s.paymentId));
  const looseFriendPayments = payments.filter((p) => !suggestedPayIds.has(p.id) && /venmo|zelle|paypal|cash app/i.test(`${p.name} ${p.account_name}`) && p.category !== "Side Income");

  const list = claims.filter((c) => {
    if (person && c.person !== person) return false;
    // While carrying a reimbursement, only open items can take it.
    if (tab === "open" || carrying) return c.status === "outstanding" || c.status === "partial";
    if (tab === "resolved") return c.status === "resolved" || c.status === "forgiven";
    return true;
  });

  const tabHref = (t: string) => `/reimbursements?tab=${t}${person ? `&person=${encodeURIComponent(person)}` : ""}`;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label="Owed to you" value={money(owed)} hint={`${open.length} open · ${people.length} ${people.length === 1 ? "person" : "people"}${unnamed ? ` · ${unnamed} not sure who` : ""}`} />
          <Stat label="Paid back · 90 days" value={<span className="text-pos">{money(backRecently)}</span>} hint="matched paybacks" />
          <Stat label="Avg. time to get paid" value={avgDays != null ? `${avgDays} days` : "—"} hint="from expense to last payment" />
          <div>
            <Stat label="Recovered overall" value={totalTracked ? `${Math.round((totalBack / totalTracked) * 100)}%` : "—"} hint={`${money(totalBack)} of ${money(totalTracked)}`} />
            <Progress value={totalTracked ? totalBack / totalTracked : 0} tone="good" className="mt-2" />
          </div>
        </div>
      </Card>

      {(shownSuggestions.length > 0 || looseFriendPayments.length > 0) && (
        <Card>
          <CardTitle
            sub="Incoming payments that look like someone paying you back. Linking them keeps paybacks out of your income."
            action={
              shownSuggestions.some((s) => s.score >= 85) && (
                <button className={btn.primary} disabled={pending} onClick={() => run(() => autoMatchAll(85))}>
                  <Sparkles size={15} /> Match all confident
                </button>
              )
            }
          >
            Review matches
          </CardTitle>
          <ul className="flex flex-col gap-2">
            {shownSuggestions.map((s) => {
              const c = claimById.get(s.claimId)!;
              const p = payById.get(s.paymentId)!;
              return (
                <li key={`${s.claimId}-${s.paymentId}`} className="grid items-center gap-3 rounded-xl border border-line p-3 md:grid-cols-[1fr_auto_1fr_auto]">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-good-bg text-good-ink">
                      <ArrowRight size={16} className="rotate-180" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {p.merchant ?? p.name} <span className="text-pos tabular">+{money(p.remaining)}</span>
                      </div>
                      <div className="truncate text-xs text-ink-3">
                        {fmtDate(p.date)} · {p.account_name}
                        {p.notes && <> · “{p.notes}”</>}
                      </div>
                    </div>
                  </div>
                  <Link2 size={16} className="hidden text-ink-3 md:block" />
                  <div className="flex min-w-0 items-center gap-3">
                    <Who name={c.person} size={32} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {c.person === SOMEONE ? <>Owed back on {c.expense_name}</> : <>{c.person}&apos;s share of {c.expense_name}</>}
                      </div>
                      <div className="truncate text-xs text-ink-3">
                        {fmtDate(c.expense_date)} · {money(c.remaining)} left
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 md:justify-end">
                    <div className="mr-1 hidden flex-wrap gap-1 lg:flex">
                      <Badge tone={s.score >= 85 ? "good" : "info"}>{s.score >= 85 ? "Strong" : "Possible"} match</Badge>
                    </div>
                    <button
                      className={btn.secondary}
                      disabled={pending}
                      title={s.reasons.join(" · ")}
                      onClick={() => run(() => acceptSuggestions([{ claimId: s.claimId, paymentId: s.paymentId, amount: s.amount }]))}
                    >
                      <Check size={15} /> Link {money(s.amount)}
                    </button>
                    <button
                      className={btn.ghost}
                      aria-label="Not a match"
                      onClick={() => setDismissed(new Set([...dismissed, `${s.claimId}-${s.paymentId}`]))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="text-[11px] text-ink-3 md:col-span-4">Why: {s.reasons.join(" · ")}</div>
                </li>
              );
            })}
          </ul>
          {looseFriendPayments.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <div className="mb-2 text-xs font-medium text-ink-2">Other money from friends with no obvious match</div>
              <ul className="flex flex-col gap-1">
                {looseFriendPayments.slice(0, 6).map((p) => (
                  <li key={p.id}>
                    <Link href={`/transactions?open=${p.id}`} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-hover">
                      <span className="truncate">
                        {p.merchant ?? p.name} <span className="text-xs text-ink-3">· {fmtDate(p.date)} {p.notes && `· “${p.notes}”`}</span>
                      </span>
                      <span className="tabular text-pos">+{money(p.remaining)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {people.length > 0 && (
        <div>
          <h2 className="mb-3 text-[15px] font-semibold">Who owes you</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {people.map((p) => (
              <PersonCard key={p.name} p={p} active={person === p.name} />
            ))}
          </div>
        </div>
      )}

      <div className={clsx(paybacks.length > 0 && "flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start")}>
      {paybacks.length > 0 && (
        <div className="lg:order-2">
          <PaybackTray
            paybacks={paybacks}
            held={held}
            onHold={setHeld}
            onDragStart={setHeld}
            onDragEnd={() => {
              setHeld(null);
              setOver(null);
            }}
            target="item"
          />
        </div>
      )}
      <Card pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-sm">
            {[
              ["open", `Open (${open.length})`],
              ["resolved", "Resolved"],
              ["all", "All"],
            ].map(([k, l]) => (
              <Link key={k} href={tabHref(k)} className={clsx("rounded-md px-3 py-1.5 font-medium", tab === k ? "bg-muted" : "text-ink-2 hover:text-ink")}>
                {l}
              </Link>
            ))}
          </div>
          {person && (
            <Link href={`/reimbursements?tab=${tab}`} className="inline-flex items-center gap-1.5 rounded-full bg-muted py-1 pr-2.5 pl-1 text-xs font-medium">
              <Avatar name={person} size={20} /> {person} <X size={12} />
            </Link>
          )}
        </div>
        {list.length === 0 ? (
          <div className="p-6">
            <Empty title={tab === "open" ? "All square" : "Nothing here yet"}>
              {tab === "open" ? (
                <>Nobody owes you money right now. </>
              ) : null}
              In <Link href="/transactions?view=expenses" className="text-accent">Expenses</Link>, hover a purchase and click &ldquo;Owed back&rdquo;, or open it and choose &ldquo;Split with friends&rdquo;, to start tracking.
            </Empty>
          </div>
        ) : (
          <ul>
            {list.map((c) => (
              <ClaimItem key={c.id} c={c} payments={payments} run={run} pending={pending} drop={dropOn(c)} />
            ))}
          </ul>
        )}
      </Card>
      </div>

      {toast && <div className="fixed right-6 bottom-6 z-50 rounded-xl bg-ink px-4 py-2.5 text-sm text-page shadow-lg">{toast}</div>}
    </div>
  );
}

/** A friend's avatar, or a question mark for money flagged before you knew who owes it. */
function Who({ name, size }: { name: string; size: number }) {
  if (name !== SOMEONE) return <Avatar name={name} size={size} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-muted text-ink-3" style={{ width: size, height: size }}>
      <HelpCircle size={Math.round(size * 0.55)} />
    </span>
  );
}

function PersonCard({ p, active }: { p: { name: string; owed: number; count: number; oldest: number; items: Claim[]; aliases: string }; active: boolean }) {
  const [copied, setCopied] = useState(false);
  const first = p.name.split(" ")[0];
  const what = p.items
    .slice(0, 3)
    .map((c) => c.note || c.expense_name)
    .join(", ");
  const message = `Hey ${first}! Quick reminder: ${money(p.owed)} for ${what}${p.items.length > 3 ? " and more" : ""}. Thanks! 🙏`;
  const handle = p.aliases
    .split(",")
    .map((a) => a.trim())
    .find((a) => a.startsWith("@"));
  const venmo = `https://venmo.com/?txn=charge&audience=private&amount=${p.owed.toFixed(2)}&note=${encodeURIComponent(what)}${handle ? `&recipients=${encodeURIComponent(handle.slice(1))}` : ""}`;
  return (
    <div className={clsx("rounded-2xl border bg-surface p-4", active ? "border-accent" : "border-line")}>
      <Link href={`/reimbursements?tab=open&person=${encodeURIComponent(p.name)}`} className="flex items-center gap-3">
        <Avatar name={p.name} size={36} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{p.name}</div>
          <div className="text-xs text-ink-3">
            {p.count} item{p.count === 1 ? "" : "s"} · oldest {p.oldest}d
          </div>
        </div>
      </Link>
      <div className="mt-3 text-xl font-semibold tracking-tight">{money(p.owed)}</div>
      {p.oldest > 30 && (
        <div className="mt-1">
          <Badge tone="warn">Over 30 days</Badge>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button
          className={clsx(btn.secondary, "flex-1 px-2 py-1.5 text-xs")}
          onClick={() => {
            navigator.clipboard?.writeText(message);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          title={message}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy reminder"}
        </button>
        <a href={venmo} target="_blank" rel="noreferrer" className={clsx(btn.secondary, "px-2 py-1.5 text-xs")} title="Open a Venmo request">
          <Send size={13} /> Request
        </a>
      </div>
    </div>
  );
}

function ClaimItem({
  c,
  payments,
  run,
  pending,
  drop,
}: {
  c: Claim;
  payments: Payment[];
  run: (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => void;
  pending: boolean;
  /** Set while a reimbursement is being carried and this item can take it. */
  drop?: Drop;
}) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const isOpen = c.status === "outstanding" || c.status === "partial";
  const pct = c.full_amount ? c.amount / c.full_amount : c.amount ? Math.min(1, (c.status === "resolved" ? c.amount : c.received) / c.amount) : 0;
  const candidates = useMemo(() => {
    const names = (c.person === SOMEONE ? [] : [c.person, ...c.aliases.split(",")]).map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
    return payments
      .map((p) => {
        const t = `${p.name} ${p.merchant ?? ""} ${p.notes ?? ""}`.toLowerCase();
        const byName = names.some((n) => n.split(/\s+/).some((w) => w.length > 2 && t.includes(w)));
        return { p, rank: (byName ? 2 : 0) + (Math.abs(p.remaining - c.remaining) < 0.01 ? 1 : 0) };
      })
      .filter((x) => x.p.date >= c.expense_date || x.rank >= 2)
      .sort((a, b) => b.rank - a.rank || b.p.date.localeCompare(a.p.date));
  }, [c, payments]);
  const shownCandidates = all ? candidates : candidates.slice(0, 6);

  return (
    <li className="border-b border-line last:border-b-0">
      <div
        className={clsx(
          "grid cursor-pointer items-center gap-3 px-5 py-3.5 hover:bg-hover md:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_12.5rem]",
          drop?.likely && "bg-accent-soft/60",
          drop?.over && "bg-accent-soft outline-2 -outline-offset-2 outline-accent",
        )}
        onClick={() => (drop ? drop.onDrop() : setOpen(!open))}
        onDragOver={
          drop
            ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "link";
                drop.onOver();
              }
            : undefined
        }
        onDragLeave={drop ? (e) => !e.currentTarget.contains(e.relatedTarget as Node) && drop.onLeave() : undefined}
        onDrop={
          drop
            ? (e) => {
                e.preventDefault();
                drop.onDrop();
              }
            : undefined
        }
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">{c.expense_icon}</span>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">
              {c.expense_name}
              {c.note && <span className="font-normal text-ink-3"> · {c.note}</span>}
            </div>
            <div className="text-xs text-ink-3">
              {fmtDate(c.expense_date, { month: "short", day: "numeric", year: "numeric" })} · you paid {money(-c.expense_amount)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Who name={c.person} size={24} />
          <span className={clsx("truncate", c.person === SOMEONE && !c.payments.length && "text-ink-3")}>
            {c.person === SOMEONE && c.payments.length ? `Shared · ${c.payments.length} payment${c.payments.length === 1 ? "" : "s"}` : c.person}
          </span>
        </div>
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="tabular font-medium">{money(c.full_amount ?? c.amount)}</span>
            <span className="tabular text-xs text-ink-3">
              {c.status === "forgiven"
                ? "forgiven"
                : c.full_amount != null
                  ? `${money(c.amount)} back · ${money(c.full_amount - c.amount)} yours`
                  : `${money(c.status === "resolved" ? c.amount : c.received)} back`}
            </span>
          </div>
          <Progress value={pct} tone={c.status === "resolved" ? "good" : "accent"} className="mt-1.5 h-1.5" />
        </div>
        <div className="flex items-center justify-end gap-2">
          {drop?.likely && <Badge tone="info">Likely · {drop.likely}</Badge>}
          {!drop && c.status === "partial" && (
            <button
              className="rounded-full border border-line px-2 py-0.5 text-[11px] font-medium text-ink-2 hover:bg-muted hover:text-ink"
              title={`Done linking paybacks: the ${money(c.remaining)} left is your share`}
              disabled={pending}
              onClick={(e) => {
                e.stopPropagation();
                run(() => closeReimbursement(c.id));
              }}
            >
              Close
            </button>
          )}
          <ClaimBadge status={c.status} />
          {isOpen && c.age_days > 30 && <Badge tone="bad">{c.age_days}d</Badge>}
          <ChevronDown size={16} className={clsx("text-ink-3 transition", open && "rotate-180")} />
        </div>
      </div>
      {open && (
        <div className="grid gap-4 bg-surface-2 px-5 py-4 md:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-semibold text-ink-2">Payments received</div>
            {c.payments.length ? (
              <ul className="flex flex-col gap-1.5">
                {c.payments.map((p) => (
                  <li key={p.txn_id} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm">
                    <span className="min-w-0 truncate">
                      {fmtDate(p.date)} · {p.name}
                      {p.notes && <span className="text-xs text-ink-3"> “{p.notes}”</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular text-pos">+{money(p.amount)}</span>
                      <button className="text-xs text-ink-3 hover:text-ink" onClick={() => run(() => unmatchPayment(c.id, p.txn_id))}>
                        Unlink
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">{c.stored_status === "settled" ? "Marked as paid outside the app." : "Nothing yet."}</p>
            )}
            {c.full_amount != null && (
              <p className="mt-2 text-xs text-ink-2">
                Closed: {money(c.amount)} of {money(c.full_amount)} came back, the other {money(c.full_amount - c.amount)} is your share.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-1 text-xs">
              {isOpen && (
                <>
                  {c.received > 0 && (
                    <button className={clsx(btn.secondary, "px-2.5 py-1.5 text-xs")} disabled={pending} onClick={() => run(() => closeReimbursement(c.id))}>
                      <Check size={13} /> Close: the {money(c.remaining)} left is my share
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
              <Link href={`/transactions?open=${c.expense_txn_id}`} className={btn.ghost}>
                Open expense
              </Link>
            </div>
          </div>
          {isOpen && (
            <div>
              <div className="mb-2 text-xs font-semibold text-ink-2">
                Link an incoming payment{c.person === SOMEONE && <span className="font-normal text-ink-3"> · anyone can chip in; close it when you're done</span>}
              </div>
              {candidates.length ? (
                <ul className="flex flex-col gap-1.5">
                  {shownCandidates.map(({ p, rank }) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm">
                      <span className="min-w-0 truncate">
                        {fmtDate(p.date)} · {p.merchant ?? p.name} {rank >= 2 && <Badge tone="info">Likely</Badge>}
                        {p.notes && <span className="block truncate text-xs text-ink-3">“{p.notes}”</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="tabular text-pos">+{money(p.remaining)}</span>
                        <button className={clsx(btn.secondary, "px-2 py-1 text-xs")} disabled={pending} onClick={() => run(() => matchPayment(c.id, p.id))}>
                          Link
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-3">No unlinked incoming payments in the last 6 months.</p>
              )}
              {candidates.length > 6 && (
                <button className="mt-2 text-xs text-ink-3 hover:text-ink" onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show all ${candidates.length}`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
