"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Wand2 } from "lucide-react";
import { budgetsFromAverage, setBudget } from "@/app/actions";
import { btn } from "./ui";

export function BudgetInput({ categoryId, value }: { categoryId: number; value: number | null }) {
  const router = useRouter();
  const [v, setV] = useState(value != null ? String(Math.round(value)) : "");
  const [pending, start] = useTransition();
  const save = () => {
    const n = v.trim() === "" ? null : Number(v.replace(/[$,]/g, ""));
    if (n === value || (n != null && Number.isNaN(n))) return;
    start(async () => {
      await setBudget(categoryId, n);
      router.refresh();
    });
  };
  return (
    <div className="relative w-24">
      <span className="absolute top-1/2 left-2 -translate-y-1/2 text-xs text-ink-3">$</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        inputMode="decimal"
        placeholder="—"
        aria-label="Monthly budget"
        className={clsx(
          "tabular w-full rounded-md border border-transparent bg-transparent py-1 pr-2 pl-5 text-right text-sm hover:border-line-strong focus:border-accent focus:bg-surface focus:outline-none",
          pending && "opacity-50",
        )}
      />
    </div>
  );
}

export function AutoBudgetButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      className={btn.secondary}
      disabled={pending}
      onClick={() =>
        start(async () => {
          await budgetsFromAverage();
          router.refresh();
        })
      }
    >
      <Wand2 size={15} /> {pending ? "Calculating…" : "Suggest from last 3 months"}
    </button>
  );
}
