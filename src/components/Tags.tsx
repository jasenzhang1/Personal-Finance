"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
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

/** Where the typed text sits in a tag's name: matches at the start of a word come first. */
function matchAt(name: string, q: string): number {
  if (!q) return 0;
  const n = name.toLowerCase();
  if (n.startsWith(q)) return 0;
  const word = n.search(new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  if (word >= 0) return word;
  return n.indexOf(q);
}

/** The name with the typed letters in bold. */
function Highlight({ text, q }: { text: string; q: string }) {
  const at = q ? matchAt(text, q) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-semibold text-ink">{text.slice(at, at + q.length)}</strong>
      {text.slice(at + q.length)}
    </>
  );
}

type Choice =
  | { type: "tag"; tag: Category; section: string }
  | { type: "new"; kind: Kind };

/**
 * The tag pill on each transaction. Click it, type a few letters of a tag, and the best
 * match is highlighted: Enter picks it, ↑/↓ move, Esc closes. "+ New tag" sits at the bottom
 * to make one on the spot (named with what you typed).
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
  const [creating, setCreating] = useState<{ kind: Kind; name: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);
  const defaultKind: Kind =
    txn.kind === "income" || (txn.kind !== "expense" && txn.amount > 0)
      ? "income"
      : "expense";
  return (
    <>
      <span className={clsx("relative inline-flex max-w-full items-center", className)}>
        <button
          ref={btnRef}
          type="button"
          aria-label="Change tag"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => {
            setSeed("");
            setOpen((o) => !o);
          }}
          onKeyDown={(e) => {
            // Enter / ↓ on the focused pill opens it; typing a letter opens it with that letter.
            if (open) return;
            if (e.key === "Enter" || e.key === "ArrowDown" || e.key === " ") {
              e.preventDefault();
              setSeed("");
              setOpen(true);
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              setSeed(e.key);
              setOpen(true);
            }
          }}
          className="tag-chip inline-flex max-w-full cursor-pointer items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-xs font-medium"
          style={chipStyle(colorOf(categories, txn.category_id))}
        >
          <span>{txn.icon ?? "❔"}</span>
          <span className="truncate">{txn.category ?? "Uncategorized"}</span>
        </button>
      </span>
      {open && (
        <TagPicker
          anchor={btnRef}
          initialQuery={seed}
          categories={categories}
          currentId={txn.category_id}
          firstKind={txn.kind}
          defaultKind={defaultKind}
          onClose={() => {
            setOpen(false);
            btnRef.current?.focus();
          }}
          onPick={(c, q) => {
            setOpen(false);
            if (c.type === "new") setCreating({ kind: c.kind, name: q });
            else if (c.tag.id !== txn.category_id) onChange(c.tag.id);
            btnRef.current?.focus();
          }}
        />
      )}
      {creating && (
        <NewTagDialog
          kind={creating.kind}
          initialName={creating.name}
          categories={categories}
          txnId={txn.id}
          onClose={() => setCreating(null)}
        />
      )}
    </>
  );
}

/** The search-as-you-type tag list, floating under the pill. */
function TagPicker({
  anchor,
  initialQuery,
  categories,
  currentId,
  firstKind,
  defaultKind,
  onClose,
  onPick,
}: {
  anchor: React.RefObject<HTMLButtonElement | null>;
  initialQuery: string;
  categories: Category[];
  currentId: number | null;
  firstKind: string | null;
  defaultKind: Kind;
  onClose: () => void;
  onPick: (c: Choice, query: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const q = query.trim().toLowerCase();
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);

  // The tags that match, by section, then the two "+ New tag" choices.
  const sections = tagSections(categories, firstKind)
    .map((s) => ({
      ...s,
      tags: q
        ? s.tags.filter((t) => matchAt(t.name, q) >= 0 || s.label.toLowerCase().includes(q))
        : s.tags,
    }))
    .filter((s) => s.tags.length > 0);
  const flat: Choice[] = [
    ...sections.flatMap((s) => s.tags.map((tag) => ({ type: "tag" as const, tag, section: s.key }))),
    { type: "new", kind: defaultKind },
    { type: "new", kind: defaultKind === "expense" ? "income" : "expense" },
  ];
  const tagCount = flat.length - 2;

  // What Enter would pick: the current tag before you type, then the best match.
  const best = (() => {
    if (!q) return Math.max(0, flat.findIndex((c) => c.type === "tag" && c.tag.id === currentId));
    if (tagCount === 0) return 0;
    let bi = 0;
    let bs = Infinity;
    flat.forEach((c, i) => {
      if (c.type !== "tag") return;
      const at = matchAt(c.tag.name, q);
      // Prefer: name starts with it, then a word starts with it, then anywhere; shorter names first.
      const wordStart = at === 0 || !/[a-z0-9]/i.test(c.tag.name[at - 1]);
      const score = at < 0 ? 1e6 : (at === 0 ? 0 : wordStart ? 1000 : 2000) + c.tag.name.length;
      if (score < bs) {
        bs = score;
        bi = i;
      }
    });
    return bs >= 1e6 ? 0 : bi;
  })();
  // Follows the best match until you move with the arrow keys or mouse.
  const [moved, setActive] = useState<number | null>(null);
  const active = moved ?? best;

  // Float under the pill (or above it near the bottom of the screen).
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 8;
      const above = r.top - 8;
      const left = Math.min(r.left, window.innerWidth - 272);
      setPos(
        below >= 240 || below >= above
          ? { left, top: r.bottom + 4, maxHeight: Math.min(360, below) }
          : { left, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(360, above) },
      );
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  // Close on a click elsewhere or when the page scrolls under it.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!boxRef.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    const scroll = (e: Event) => {
      if (!boxRef.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [anchor, onClose]);

  // Keep the highlighted row in view.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, pos]);

  const row = (c: Choice, i: number, children: React.ReactNode) => (
    <div
      key={c.type === "tag" ? c.tag.id : `new-${c.kind}`}
      data-i={i}
      role="option"
      aria-selected={i === active}
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => i !== active && setActive(i)}
      onClick={() => onPick(c, query.trim())}
      className={clsx(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px]",
        i === active ? "bg-accent-soft text-ink" : "text-ink-2",
      )}
    >
      {children}
    </div>
  );

  let i = 0;
  if (!pos) return null;
  return createPortal(
    <div
      ref={boxRef}
      className="fixed z-[60] flex w-64 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl"
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(null);
        }}
        placeholder="Type a tag…"
        aria-label="Search tags"
        role="combobox"
        aria-expanded
        className="border-b border-line bg-transparent px-3 py-2 text-[13px] outline-none placeholder:text-ink-3"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((active + 1) % flat.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((active - 1 + flat.length) % flat.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (flat[active]) onPick(flat[active], query.trim());
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === "Tab") {
            onClose();
          }
        }}
      />
      <div ref={listRef} role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1">
        {sections.map((s) => (
          <div key={s.key}>
            <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-ink-3 uppercase">{s.label}</div>
            {s.tags.map((t) => {
              const c = flat[i];
              const idx = i++;
              return row(
                c,
                idx,
                <>
                  <span className="w-5 text-center">{t.icon}</span>
                  <span className="truncate">
                    <Highlight text={t.name} q={q} />
                  </span>
                  {t.id === currentId && <span className="ml-auto text-[11px] text-ink-3">current</span>}
                </>,
              );
            })}
          </div>
        ))}
        {tagCount === 0 && <div className="px-2 py-2 text-xs text-ink-3">No tag matches “{query.trim()}”.</div>}
        <div className="mt-1 border-t border-line pt-1">
          {flat.slice(tagCount).map((c) => {
            const idx = i++;
            const word = c.type === "new" && c.kind === "expense" ? "expense" : "revenue";
            return row(
              c,
              idx,
              <span className="truncate">
                + New {word} tag{query.trim() ? ` “${query.trim()}”` : "…"}
              </span>,
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Small dialog to name a new tag (and optionally group it), then tag the transaction with it. */
export function NewTagDialog({
  kind,
  initialName = "",
  categories,
  txnId,
  onClose,
}: {
  kind: Kind;
  initialName?: string;
  categories: Category[];
  txnId?: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({ name: initialName, group: "", icon: "" });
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
