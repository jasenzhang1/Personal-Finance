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

export function RuleForm({ categories }: { categories: Category[] }) {
  const { pending, msg, run } = useRun();
  const [f, setF] = useState({ match: "", cat: String(categories[0]?.id ?? ""), rename: "" });
  return (
    <form
      className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addRule(f.match, Number(f.cat), f.rename), () => setF({ ...f, match: "", rename: "" }));
      }}
    >
      <input required value={f.match} onChange={(e) => setF({ ...f, match: e.target.value })} placeholder="If description contains…" className={input} />
      <select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })} className={select}>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.icon} {c.name}
          </option>
        ))}
      </select>
      <input value={f.rename} onChange={(e) => setF({ ...f, rename: e.target.value })} placeholder="Rename to (optional)" className={input} />
      <button className={btn.primary} disabled={pending}>
        Add rule
      </button>
      {msg && <p className="text-xs text-ink-2 sm:col-span-4">{msg}</p>}
    </form>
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
