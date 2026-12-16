"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * Text you can click and change in place, without opening the transaction drawer.
 * Enter or clicking away saves, Escape cancels. Shows the new text straight away.
 */
export function InlineEdit({
  value,
  placeholder,
  label,
  onSave,
  className,
  dimWhenEmpty = true,
}: {
  value: string | null;
  /** Shown (dimmed) when there's no value, e.g. the bank's name for the place. */
  placeholder: string;
  label: string;
  onSave: (v: string) => Promise<unknown>;
  className?: string;
  dimWhenEmpty?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [shown, setShown] = useState(value);
  const [, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  // A fresh value from the server (after saving, or an edit elsewhere) replaces ours.
  useEffect(() => setShown(value), [value]);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);

  const save = () => {
    setEditing(false);
    const next = draft.trim();
    if (next === (shown ?? "").trim()) return;
    setShown(next || null);
    start(() => void onSave(next));
  };

  if (editing) {
    return (
      <input
        ref={ref}
        aria-label={label}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") {
            setDraft(shown ?? "");
            setEditing(false);
          }
        }}
        className={clsx("-mx-1.5 w-full min-w-0 rounded-md border border-accent bg-surface px-1.5 py-0.5 text-sm outline-none", className)}
      />
    );
  }
  return (
    <button
      type="button"
      title={`${shown || placeholder} (click to edit)`}
      aria-label={`${label}: ${shown || placeholder}. Click to edit`}
      onClick={(e) => {
        e.stopPropagation();
        setDraft(shown ?? "");
        setEditing(true);
      }}
      className={clsx(
        "-mx-1.5 min-w-0 max-w-full cursor-text truncate rounded-md px-1.5 py-0.5 text-left text-sm hover:bg-muted hover:ring-1 hover:ring-line",
        !shown && dimWhenEmpty && "text-ink-3",
        className,
      )}
    >
      {shown || placeholder}
    </button>
  );
}
