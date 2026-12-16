"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { addRule, deleteRule, savePerson } from "@/app/actions";
import type { Category } from "@/lib/queries";
import { Avatar, btn, input, select } from "./ui";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? r.message ?? null : r.error ?? "Error");
      if (r.ok) after?.();
      router.refresh();
    });
  return { pending, msg, run };
}

export function RuleForm({ categories, accounts }: { categories: Category[]; accounts: { id: number; label: string }[] }) {
  const { pending, msg, run } = useRun();
  const blank = { match: "", cat: String(categories.find((c) => c.kind === "expense")?.id ?? ""), rename: "", hide: false, account: "", direction: "" };
  const [f, setF] = useState(blank);
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            addRule(f.match, f.hide ? undefined : Number(f.cat), f.rename, {
              hide: f.hide,
              accountId: f.account ? Number(f.account) : null,
              direction: (f.direction || null) as "in" | "out" | null,
            }),
          () => setF(blank),
        );
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr]">
        <input required value={f.match} onChange={(e) => setF({ ...f, match: e.target.value })} placeholder="If description contains…" className={input} />
        {f.hide ? (
          <div className="flex items-center rounded-lg border border-dashed border-line-strong px-3 text-sm text-ink-2">Hidden from every table</div>
        ) : (
          <select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })} className={select} aria-label="Tag">
            {(["expense", "income", "investing", "transfer", "reimbursement"] as const).map((k) => (
              <optgroup key={k} label={{ expense: "Expense tags", income: "Revenue tags", investing: "Investing", transfer: "Transfers", reimbursement: "Friend paybacks" }[k]}>
                {categories
                  .filter((c) => c.kind === k)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
        <input value={f.rename} onChange={(e) => setF({ ...f, rename: e.target.value })} placeholder="Rename to (optional)" className={input} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })} className={select} aria-label="Only in account">
          <option value="">In any account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              Only in {a.label}
            </option>
          ))}
        </select>
        <select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })} className={select} aria-label="Money in or out">
          <option value="">Money in or out</option>
          <option value="out">Only money out</option>
          <option value="in">Only money in</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={f.hide} onChange={(e) => setF({ ...f, hide: e.target.checked })} />
          Hide it (e.g. paying your own card)
        </label>
        <button className={`${btn.primary} ml-auto`} disabled={pending}>
          Add rule
        </button>
      </div>
      {msg && <p className="text-xs text-ink-2">{msg}</p>}
    </form>
  );
}

/** One-click "always tag X as Y", learned from how you've tagged things. */
export function SuggestedRule({ match, categoryId, label }: { match: string; categoryId: number; label: string }) {
  const { pending, msg, run } = useRun();
  return (
    <span className="flex items-center gap-2">
      {msg && <span className="text-xs text-ink-3">{msg}</span>}
      <button className={btn.secondary} disabled={pending} onClick={() => run(() => addRule(match, categoryId, ""))} aria-label={label}>
        Make it a rule
      </button>
    </span>
  );
}

export function DeleteRule({ id }: { id: number }) {
  const { pending, run } = useRun();
  return (
    <button className={btn.ghost} disabled={pending} onClick={() => run(() => deleteRule(id))} aria-label="Delete rule">
      <Trash2 size={14} />
    </button>
  );
}

export function PersonRow({ id, name, aliases }: { id: number | null; name: string; aliases: string }) {
  const { pending, msg, run } = useRun();
  const [f, setF] = useState({ name, aliases });
  const dirty = f.name !== name || f.aliases !== aliases;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => savePerson(id, f.name, f.aliases), () => !id && setF({ name: "", aliases: "" }));
      }}
    >
      {id ? <Avatar name={name} size={30} /> : <span className="w-[30px]" />}
      <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Full name" className={`${input} w-44 flex-none`} />
      <input
        value={f.aliases}
        onChange={(e) => setF({ ...f, aliases: e.target.value })}
        placeholder="@venmo-handle, nickname, Zelle name"
        className={`${input} min-w-48 flex-1`}
      />
      <button className={id ? btn.secondary : btn.primary} disabled={pending || (!!id && !dirty)}>
        {id ? "Save" : "Add"}
      </button>
      {msg && <span className="w-full pl-10 text-xs text-bad-ink">{msg}</span>}
    </form>
  );
}
