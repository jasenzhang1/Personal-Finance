"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { usePlaidLink } from "react-plaid-link";
import { Eye, EyeOff, Link2, MoreHorizontal, Pencil, Sparkles, Trash2, Upload } from "lucide-react";
import {
  createManualAccount,
  deleteAccount,
  importCsv,
  loadDemoData,
  plaidExchange,
  plaidLinkToken,
  removeDemoData,
  updateAccount,
} from "@/app/actions";
import { btn, input, select } from "./ui";

type R = { ok: boolean; message?: string; error?: string };

function useRunner() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<R>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error ?? "Error" });
      router.refresh();
      if (r.ok) after?.();
    });
  return { pending, msg, run, setMsg };
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p className={clsx("mt-3 rounded-lg px-3 py-2 text-sm", msg.ok ? "bg-good-bg text-good-ink" : "bg-bad-bg text-bad-ink")}>{msg.text}</p>;
}

/* ---------------------------------------------------------------- Plaid */

export function PlaidLinkButton({ configured, updateItemId, label = "Connect an account" }: { configured: boolean; updateItemId?: number; label?: string }) {
  const { pending, msg, run, setMsg } = useRunner();
  const [token, setToken] = useState<string | null>(null);
  const onSuccess = useCallback((publicToken: string | null) => publicToken && run(() => plaidExchange(publicToken)), [run]);
  const { open, ready } = usePlaidLink({ token, onSuccess, onExit: (err) => err && setMsg({ ok: false, text: err.display_message || err.error_message }) });

  useEffect(() => {
    if (token && ready) open();
  }, [token, ready, open]);

  if (!configured) {
    return (
      <div className="rounded-lg bg-warn-bg px-3 py-2.5 text-sm text-warn-ink">
        Add your free Plaid keys to <code className="font-mono text-xs">.env.local</code> to link banks automatically. See the README.
      </div>
    );
  }
  return (
    <div>
      <button
        className={btn.primary}
        disabled={pending}
        onClick={async () => {
          const r = await plaidLinkToken(updateItemId);
          if (r.ok) setToken(r.token);
          else setMsg({ ok: false, text: r.error });
        }}
      >
        <Link2 size={15} /> {pending ? "Syncing…" : label}
      </button>
      <Msg msg={msg} />
    </div>
  );
}

/* ---------------------------------------------------------------- CSV */

export function CsvImportForm({ accounts }: { accounts: { id: number; label: string }[] }) {
  const { pending, msg, run } = useRunner();
  const [target, setTarget] = useState("");
  return (
    <form
      action={(fd) => run(() => importCsv(fd))}
      className="flex flex-col gap-3"
    >
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm hover:bg-hover">
        <Upload size={18} className="text-ink-3" />
        <span className="font-medium">Choose a CSV statement</span>
        <span className="text-xs text-ink-3">Venmo, PayPal, SoFi, Bank of America, Chase, Amex…</span>
        <input type="file" name="file" accept=".csv,text/csv" required className="mt-2 text-xs" />
      </label>
      <div className="grid gap-2">
        <select name="accountId" value={target} onChange={(e) => setTarget(e.target.value)} className={select}>
          <option value="">Create a new account…</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              Add to {a.label}
            </option>
          ))}
        </select>
        <input name="balance" inputMode="decimal" placeholder="Current balance (optional)" className={input} />
      </div>
      {!target && (
        <div className="grid gap-2">
          <input name="newName" placeholder="Account name, e.g. Venmo" className={input} />
          <select name="newType" className={select} defaultValue="">
            <option value="">Detect type</option>
            <option value="cash">Checking / savings</option>
            <option value="wallet">Wallet (Venmo, PayPal, Cash App)</option>
            <option value="credit">Credit card</option>
          </select>
        </div>
      )}
      <label className="flex items-center gap-2 text-xs text-ink-2">
        <input type="checkbox" name="flip" /> Purchases show as positive numbers in this file (some credit card exports)
      </label>
      <div>
        <button className={btn.primary} disabled={pending}>
          {pending ? "Importing…" : "Import"}
        </button>
      </div>
      <Msg msg={msg} />
    </form>
  );
}

/* ---------------------------------------------------------------- manual */

export function ManualAccountForm() {
  const { pending, msg, run } = useRunner();
  const [f, setF] = useState({ name: "", institution: "", type: "cash", balance: "" });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createManualAccount(f.name, f.institution, f.type, Number(f.balance) || 0), () => setF({ name: "", institution: "", type: "cash", balance: "" }));
      }}
    >
      <div className="grid gap-2">
        <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name, e.g. Car, Cash, 401(k)" className={input} />
        <input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} placeholder="Institution (optional)" className={input} />
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={select}>
          <option value="cash">Cash / bank</option>
          <option value="investment">Investment</option>
          <option value="credit">Credit card</option>
          <option value="loan">Loan</option>
          <option value="other">Other asset (car, home…)</option>
        </select>
        <input required value={f.balance} onChange={(e) => setF({ ...f, balance: e.target.value })} inputMode="decimal" placeholder="Balance" className={input} />
      </div>
      <div>
        <button className={btn.secondary} disabled={pending}>
          Add account
        </button>
      </div>
      <Msg msg={msg} />
    </form>
  );
}

/* ---------------------------------------------------------------- per-account menu */

export function AccountMenu({ id, hidden, manual, balance, name }: { id: number; hidden: boolean; manual: boolean; balance: number; name: string }) {
  const { pending, run } = useRunner();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className={btn.ghost} onClick={() => setOpen(!open)} aria-label={`Options for ${name}`} disabled={pending}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-surface py-1 text-sm shadow-xl">
            {manual && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 hover:bg-hover"
                onClick={() => {
                  setOpen(false);
                  const v = prompt(`New balance for ${name}`, String(balance));
                  if (v != null && !Number.isNaN(Number(v))) run(() => updateAccount(id, { balance: Number(v) }));
                }}
              >
                <Pencil size={14} /> Update balance
              </button>
            )}
            <button
              className="flex w-full items-center gap-2 px-3 py-2 hover:bg-hover"
              onClick={() => {
                const v = prompt("Rename account", name);
                setOpen(false);
                if (v) run(() => updateAccount(id, { name: v }));
              }}
            >
              <Pencil size={14} /> Rename
            </button>
            <button
              className="flex w-full items-center gap-2 px-3 py-2 hover:bg-hover"
              onClick={() => {
                setOpen(false);
                run(() => updateAccount(id, { hidden: !hidden }));
              }}
            >
              {hidden ? <Eye size={14} /> : <EyeOff size={14} />} {hidden ? "Include in totals" : "Hide from totals"}
            </button>
            <button
              className="flex w-full items-center gap-2 px-3 py-2 text-bad-ink hover:bg-bad-bg"
              onClick={() => {
                setOpen(false);
                if (confirm(`Delete ${name} and all of its transactions? This can't be undone.`)) run(() => deleteAccount(id));
              }}
            >
              <Trash2 size={14} /> Delete account
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- demo */

export function DemoButton({ mode }: { mode: "load" | "remove" }) {
  const { pending, run } = useRunner();
  const router = useRouter();
  return mode === "load" ? (
    <button className={btn.secondary} disabled={pending} onClick={() => run(() => loadDemoData(), () => router.push("/"))}>
      <Sparkles size={15} /> {pending ? "Loading…" : "Explore with demo data"}
    </button>
  ) : (
    <button
      className={clsx(btn.secondary, "py-1.5 text-xs")}
      disabled={pending}
      onClick={() => confirm("Remove all demo accounts and transactions?") && run(() => removeDemoData())}
    >
      {pending ? "Removing…" : "Remove demo data"}
    </button>
  );
}
