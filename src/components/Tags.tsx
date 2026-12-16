"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Lock, Plus, Trash2, X } from "lucide-react";
import type { Category, TagWithUsage } from "@/lib/queries";
import { PROTECTED_CATEGORIES } from "@/lib/categories";
import { addTag, editTag, removeTag, setGroupColor } from "@/app/actions";
import { btn, input } from "./ui";
import { chipStyle, sectionColor, TAG_COLOR_KEYS, TAG_COLORS, type TagColor } from "@/lib/tagColors";

/** A tag's color comes from its section (Food, Transportation…). */
export function colorOf(categories: Category[], id: number | null | undefined): TagColor {
  const c = categories.find((x) => x.id === id);
  return sectionColor(c?.group_name, c?.kind, c?.color);
}

/** A small tag chip, colored by section. */
export function TagChip({ name, icon, color, className }: { name: string; icon?: string | null; color: TagColor; className?: string }) {
  return (
    <span className={clsx("tag-chip inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-xs font-medium", className)} style={chipStyle(color)}>
      {icon && <span>{icon}</span>}
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Pick a section's color from the spreadsheet chip palette. */
function SectionColorPicker({ group, kind, chosen }: { group: string; kind: string; chosen?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current = sectionColor(group, kind, chosen);
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={`Color for ${group}`}>
      {TAG_COLOR_KEYS.map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={current === k}
          aria-label={TAG_COLORS[k].name}
          title={TAG_COLORS[k].name}
          disabled={pending}
          onClick={() => start(async () => {
            await setGroupColor(group, k);
            router.refresh();
          })}
          className={clsx("tag-chip h-5 w-5 rounded-full border", current === k ? "ring-2 ring-ink ring-offset-1 ring-offset-surface" : "hover:scale-110")}
          style={chipStyle(k)}
        />
      ))}
    </div>
  );
}

type Kind = "expense" | "income";

const KIND_LABEL: Record<string, string> = {
  expense: "Expense tags",
  income: "Revenue tags",
  reimbursement: "Paybacks (friends, work, refunds)",
  investing: "Investing (not spending)",
  transfer: "Transfers (not spending or revenue)",
};

/**
 * The tag list for a dropdown, one labeled section per group (Food, Drinks, Transportation…)
 * in your order: expense sections, then revenue, then the special tags. The kind of the
 * current transaction comes first.
 */
export function tagSections(categories: Category[], first?: string | null) {
  const order = ["expense", "income", "investing", "reimbursement", "transfer"].sort((a, b) => (a === first ? -1 : b === first ? 1 : 0));
  const out: { key: string; label: string; tags: Category[] }[] = [];
  for (const kind of order) {
    const ofKind = categories.filter((c) => c.kind === kind);
    const groups = [...new Set(ofKind.map((c) => c.group_name))];
    for (const g of groups) {
      const tags = ofKind.filter((c) => c.group_name === g);
      // Expense and revenue tags are shown by section; the special kinds keep one plain heading.
      const label =
        kind === "expense" ? g : kind === "income" ? (groups.length > 1 ? `Revenue · ${g}` : "Revenue") : KIND_LABEL[kind];
      out.push({ key: `${kind}:${g}`, label, tags });
    }
  }
  return out;
}

/**
 * The tag pill on each transaction. Opens a dropdown of expense tags and revenue tags,
 * with "+ New tag" at the bottom to make one on the spot.
 */
export function TagSelect({
  txn,
  categories,
  onChange,
  className,
}: {
  txn: {
    id: number;
    category_id: number | null;
    icon: string | null;
    category: string | null;
    kind: string | null;
    amount: number;
  };
  categories: Category[];
  onChange: (id: number) => void;
  className?: string;
}) {
  const [creating, setCreating] = useState<Kind | null>(null);
  // The real dropdown (40-odd options) is only built when you reach for it: a table of
  // a thousand rows would otherwise carry tens of thousands of hidden options.
  const [armed, setArmed] = useState(false);
  const arm = () => setArmed(true);
  const defaultKind: Kind =
    txn.kind === "income" || (txn.kind !== "expense" && txn.amount > 0)
      ? "income"
      : "expense";
  return (
    <>
      <label
        className={clsx(
          "relative inline-flex max-w-full items-center",
          className,
        )}
        onPointerEnter={arm}
        onPointerDown={arm}
        onFocus={arm}
      >
        <span
          className="tag-chip pointer-events-none inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-xs font-medium"
          style={chipStyle(colorOf(categories, txn.category_id))}
        >
          <span>{txn.icon ?? "❔"}</span>
          <span className="truncate">{txn.category ?? "Uncategorized"}</span>
        </span>
        {!armed ? (
          <button
            type="button"
            aria-label="Change tag"
            className="absolute inset-0 cursor-pointer opacity-0"
            onFocus={arm}
            onClick={arm}
          />
        ) : (
          <select
            aria-label="Change tag"
            className="absolute inset-0 cursor-pointer opacity-0"
            value={txn.category_id ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "new-expense") setCreating("expense");
              else if (v === "new-income") setCreating("income");
              else onChange(Number(v));
            }}
          >
            {tagSections(categories, txn.kind).map((s) => (
              <optgroup key={s.key} label={s.label}>
                {s.tags.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Make a new tag">
              <option
                value={defaultKind === "expense" ? "new-expense" : "new-income"}
              >
                + New {defaultKind === "expense" ? "expense" : "revenue"} tag…
              </option>
              <option
                value={defaultKind === "expense" ? "new-income" : "new-expense"}
              >
                + New {defaultKind === "expense" ? "revenue" : "expense"} tag…
              </option>
            </optgroup>
          </select>
        )}
      </label>
      {creating && (
        <NewTagDialog
          kind={creating}
          categories={categories}
          txnId={txn.id}
          onClose={() => setCreating(null)}
        />
      )}
    </>
  );
}

/** Small dialog to name a new tag (and optionally group it), then tag the transaction with it. */
export function NewTagDialog({
  kind,
  categories,
  txnId,
  onClose,
}: {
  kind: Kind;
  categories: Category[];
  txnId?: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({ name: "", group: "", icon: "" });
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const groups = [
    ...new Set(
      categories.filter((c) => c.kind === kind).map((c) => c.group_name),
    ),
  ];
  const word = kind === "expense" ? "expense" : "revenue";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <form
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addTag({ ...f, kind }, txnId);
            if (!r.ok) return setErr(r.error);
            router.refresh();
            onClose();
          });
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">New {word} tag</h2>
          <button
            type="button"
            className={btn.ghost}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
        <div className="grid grid-cols-[4rem_1fr] gap-2">
          <label className="text-xs text-ink-2">
            Icon
            <input
              value={f.icon}
              onChange={(e) => setF({ ...f, icon: e.target.value })}
              placeholder={kind === "expense" ? "🏷️" : "💰"}
              className={clsx(input, "mt-1 text-center")}
              maxLength={4}
            />
          </label>
          <label className="text-xs text-ink-2">
            Name
            <input
              ref={ref}
              required
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              placeholder={
                kind === "expense" ? "e.g. Desserts" : "e.g. Tutoring"
              }
              className={clsx(input, "mt-1")}
            />
          </label>
        </div>
        <label className="mt-3 block text-xs text-ink-2">
          Group{" "}
          <span className="text-ink-3">
            (optional: tags in a group get a subtotal, like Food + Groceries)
          </span>
          <input
            list={`groups-${kind}`}
            value={f.group}
            onChange={(e) => setF({ ...f, group: e.target.value })}
            placeholder="Stands on its own"
            className={clsx(input, "mt-1")}
          />
          <datalist id={`groups-${kind}`}>
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
        {err && <p className="mt-3 text-xs text-bad-ink">{err}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={pending}>
            {txnId ? "Create and tag" : "Create tag"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------- Settings: manage tags */

export function TagManager({ tags }: { tags: TagWithUsage[] }) {
  const lists: { kind: Kind; title: string; sub: string }[] = [
    { kind: "expense", title: "Expense tags", sub: "Where your money goes." },
    {
      kind: "income",
      title: "Revenue tags",
      sub: "Where your money comes from.",
    },
  ];
  const special = tags.filter(
    (t) => t.kind !== "expense" && t.kind !== "income",
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {lists.map((l) => (
        <div key={l.kind}>
          <h3 className="text-sm font-semibold">{l.title}</h3>
          <p className="mb-3 text-xs text-ink-3">{l.sub}</p>
          <div className="mb-1 grid grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_4.5rem] gap-2 px-0.5 text-[11px] font-medium text-ink-3 uppercase">
            <span>Icon</span>
            <span>Name</span>
            <span>Group</span>
            <span className="text-right">Used</span>
          </div>
          <div className="flex flex-col gap-3">
            {groupsOf(tags, l.kind).map((g) => {
              const inGroup = tags.filter((t) => t.kind === l.kind && t.group_name === g);
              return (
                <div key={g} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <TagChip name={g} color={sectionColor(g, l.kind, inGroup[0]?.color)} />
                    <SectionColorPicker group={g} kind={l.kind} chosen={inGroup[0]?.color} />
                  </div>
                  {inGroup.map((t) => (
                    <TagRow key={t.id} tag={t} groups={groupsOf(tags, l.kind)} />
                  ))}
                </div>
              );
            })}
          </div>
          <AddTagRow kind={l.kind} groups={groupsOf(tags, l.kind)} />
        </div>
      ))}
      {special.length > 0 && (
        <p className="text-xs text-ink-3 lg:col-span-2">
          Also built in: {special.map((t) => `${t.icon} ${t.name}`).join(", ")}.
          Use these for money moving between your own accounts, money you
          invest, and friends paying you back, so none of it counts as spending
          or revenue.
        </p>
      )}
    </div>
  );
}

const groupsOf = (tags: TagWithUsage[], kind: Kind) => [
  ...new Set(tags.filter((t) => t.kind === kind).map((t) => t.group_name)),
];

function TagRow({ tag, groups }: { tag: TagWithUsage; groups: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({
    icon: tag.icon,
    name: tag.name,
    group: tag.group_name,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const locked = PROTECTED_CATEGORIES.includes(tag.name);
  const dirty =
    f.icon !== tag.icon || f.name !== tag.name || f.group !== tag.group_name;
  const run = (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
  ) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? null : (r.error ?? "Error"));
      router.refresh();
    });
  return (
    <form
      className="grid grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_4.5rem] items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => editTag(tag.id, f));
      }}
    >
      <input
        aria-label="Icon"
        value={f.icon}
        onChange={(e) => setF({ ...f, icon: e.target.value })}
        className={clsx(input, "px-1 text-center")}
        maxLength={4}
      />
      <div className="relative">
        <input
          aria-label="Tag name"
          value={f.name}
          disabled={locked}
          title={locked ? "Used by the app, so it can't be renamed" : undefined}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          className={clsx(input, locked && "pr-7 text-ink-2")}
        />
        {locked && (
          <Lock
            size={12}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-3"
          />
        )}
      </div>
      <input
        aria-label="Group"
        list={`tag-groups-${tag.kind}`}
        value={f.group}
        onChange={(e) => setF({ ...f, group: e.target.value })}
        className={input}
      />
      <datalist id={`tag-groups-${tag.kind}`}>
        {groups.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <div className="flex items-center justify-end gap-1">
        {dirty ? (
          <button
            className={clsx(btn.primary, "px-2.5 py-1.5 text-xs")}
            disabled={pending}
          >
            Save
          </button>
        ) : (
          <>
            <span
              className="tabular text-xs text-ink-3"
              title={`${tag.txn_count} transactions`}
            >
              {tag.txn_count}
            </span>
            {!locked && (
              <button
                type="button"
                className={clsx(btn.ghost, "px-1.5")}
                disabled={pending}
                aria-label={`Delete ${tag.name}`}
                onClick={() => {
                  const fallback =
                    tag.kind === "income" ? "Other Income" : "Uncategorized";
                  const what = tag.txn_count
                    ? ` Its ${tag.txn_count} transaction${tag.txn_count === 1 ? "" : "s"} will move to ${fallback}.`
                    : "";
                  if (confirm(`Delete the tag "${tag.name}"?${what}`))
                    run(() => removeTag(tag.id));
                }}
              >
                <Trash2 size={14} />
              </button>
            )}
          </>
        )}
      </div>
      {msg && <p className="col-span-4 text-xs text-bad-ink">{msg}</p>}
    </form>
  );
}

function AddTagRow({ kind, groups }: { kind: Kind; groups: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({ icon: "", name: "", group: "" });
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="mt-3 grid grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_4.5rem] items-center gap-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addTag({ ...f, kind });
          setMsg(r.ok ? null : r.error);
          if (r.ok) setF({ icon: "", name: "", group: "" });
          router.refresh();
        });
      }}
    >
      <input
        aria-label="New tag icon"
        value={f.icon}
        onChange={(e) => setF({ ...f, icon: e.target.value })}
        placeholder={kind === "expense" ? "🏷️" : "💰"}
        className={clsx(input, "px-1 text-center")}
        maxLength={4}
      />
      <input
        aria-label="New tag name"
        required
        value={f.name}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        placeholder={`New ${kind === "expense" ? "expense" : "revenue"} tag`}
        className={input}
      />
      <input
        aria-label="New tag group"
        list={`tag-groups-${kind}`}
        value={f.group}
        onChange={(e) => setF({ ...f, group: e.target.value })}
        placeholder="Group (optional)"
        className={input}
      />
      <button
        className={clsx(btn.secondary, "px-2 py-1.5 text-xs")}
        disabled={pending}
      >
        <Plus size={13} /> Add
      </button>
      {msg && <p className="col-span-4 text-xs text-bad-ink">{msg}</p>}
    </form>
  );
}
