"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { HandCoins } from "lucide-react";
import { flagOwed } from "@/app/actions";
import { money } from "@/lib/format";
import { btn, input } from "./ui";

/**
 * A small "Owed back" button on a purchase row. One click opens a popover: who owes you (optional)
 * and how much (the whole thing unless you change it). The purchase then waits under Reimbursements
 * until you match it with the payment that pays it back.
 */
export function OwedFlag({ txnId, left, people, className }: { txnId: number; left: number; people: string[]; className?: string }) {
  const router = useRouter();
  const [openAt, setOpenAt] = useState<{ top: number; right: number } | null>(null);
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!openAt) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpenAt(null);
    };
    const shut = () => setOpenAt(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("scroll", shut, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", shut, true);
    };
  }, [openAt]);

  const save = () =>
    start(async () => {
      const r = await flagOwed(txnId, who, Number(amount.replace(/[$,]/g, "")) || undefined);
      if (!r.ok) return setError(r.error);
      setOpenAt(null);
      router.refresh();
    });

  return (
    <>
      <button
        type="button"
        title="Someone owes you for this: wait for their payback"
        className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap text-ink-3 hover:bg-muted hover:text-ink", className)}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          // Open below the button, or above it near the bottom of the screen.
          const top = r.bottom + 230 > window.innerHeight ? Math.max(8, r.top - 226) : r.bottom + 6;
          setWho("");
          setAmount("");
          setError(null);
          setOpenAt({ top, right: Math.max(8, window.innerWidth - r.right) });
        }}
      >
        <HandCoins size={12} /> Owed back
      </button>
      {openAt && (
        <div
          ref={box}
          role="dialog"
          aria-label="Flag as owed back"
          className="fixed z-40 w-72 rounded-xl border border-line bg-surface p-3 text-left shadow-lg"
          style={{ top: openAt.top, right: openAt.right }}
          onClick={(e) => e.stopPropagation()}
        >
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="text-sm font-medium">Not paid back yet</div>
            <label className="flex flex-col gap-1 text-xs text-ink-2">
              Who owes you
              <input
                autoFocus
                list={listId}
                value={who}
                onChange={(e) => setWho(e.target.value)}
                placeholder="Not sure yet"
                className={clsx(input, "py-1.5")}
              />
              <datalist id={listId}>
                {people.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-2">
              How much
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`${money(left)} (all of it)`}
                className={clsx(input, "tabular py-1.5")}
              />
            </label>
            {error && <p className="text-xs text-bad-ink">{error}</p>}
            <div className="mt-1 flex items-center justify-between gap-2">
              <Link href="/reimbursements" className="text-xs text-ink-3 hover:text-ink">
                Where it goes →
              </Link>
              <button type="submit" disabled={pending} className={clsx(btn.primary, "px-3 py-1.5 text-xs")}>
                {pending ? "Saving…" : "Flag it"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
