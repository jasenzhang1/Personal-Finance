"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { checkStatementFile } from "@/app/actions";
import type { StatementCheck } from "@/lib/audit";
import { fmtDate, money } from "@/lib/format";
import { btn, Card, CardTitle, select } from "./ui";

export function CheckControls({ year, years }: { year: string; years: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ran, setRan] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <select aria-label="Year" className={select} value={year} onChange={(e) => router.replace(`/check?year=${e.target.value}`)}>
        {years.map((y) => (
          <option key={y}>{y}</option>
        ))}
      </select>
      <button
        className={btn.primary}
        disabled={pending}
        onClick={() =>
          start(() => {
            router.refresh();
            setRan(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
          })
        }
      >
        <RefreshCw size={15} className={pending ? "animate-spin" : ""} /> {pending ? "Checking…" : "Run check"}
      </button>
      {ran && !pending && <span className="text-xs text-ink-3">Checked at {ran}</span>}
    </div>
  );
}

export function StatementCheckCard({ accounts }: { accounts: { id: number; label: string }[] }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<StatementCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <CardTitle sub="Download a statement (CSV) from your bank and check it line by line against the app. Nothing is imported or changed.">
        Check a statement
      </CardTitle>
      <form
        className="flex flex-wrap items-end gap-3"
        action={(form) =>
          start(async () => {
            const r = await checkStatementFile(form);
            if (r.ok) {
              setRes(r);
              setErr(null);
            } else {
              setErr(r.error);
              setRes(null);
            }
          })
        }
      >
        <label className="flex flex-col gap-1 text-xs text-ink-2">
          Account
          <select name="accountId" className={select} required defaultValue="">
            <option value="" disabled>
              Pick an account
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-2">
          Statement file
          <input name="file" type="file" accept=".csv,text/csv" required className="text-sm" />
        </label>
        <label className="flex items-center gap-2 pb-2 text-xs text-ink-2">
          <input type="checkbox" name="flip" /> Purchases are positive numbers in this file
        </label>
        <button className={btn.primary} disabled={pending}>
          {pending ? "Checking…" : "Check statement"}
        </button>
      </form>
      {err && <p className="mt-3 text-sm text-bad-ink">{err}</p>}
      {res && (
        <div className="mt-5">
          <p className="text-sm">
            {fmtDate(res.from, { month: "short", day: "numeric", year: "numeric" })} – {fmtDate(res.to, { month: "short", day: "numeric", year: "numeric" })}:{" "}
            <b>
              {res.matched} of {res.statementLines}
            </b>{" "}
            statement lines are in the app.{" "}
            {res.missing.length === 0 && res.extra.length === 0 ? (
              <span className="text-good-ink">It all lines up.</span>
            ) : (
              <span className="text-ink-2">
                Statement total {money(res.statementTotal)}, app total {money(res.appTotal)}.
              </span>
            )}
          </p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <Lines title={`On the statement, missing from the app (${res.missing.length})`} rows={res.missing.map((l, i) => ({ key: String(i), ...l }))} />
            <Lines
              title={`In the app, not on the statement (${res.extra.length})`}
              rows={res.extra.map((t) => ({ key: String(t.id), href: `/transactions?view=all&open=${t.id}`, ...t }))}
            />
          </div>
          {res.missing.length > 0 && (
            <p className="mt-3 text-xs text-ink-3">To add the missing lines, import the same file on the Accounts page; lines already in the app are skipped.</p>
          )}
        </div>
      )}
    </Card>
  );
}

function Lines({ title, rows }: { title: string; rows: { key: string; date: string; name: string; amount: number; href?: string }[] }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold tracking-wide text-ink-2 uppercase">{title}</div>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-3">None.</p>
      ) : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0 truncate">
                <span className="tabular mr-2 text-ink-3">{fmtDate(r.date, { month: "short", day: "numeric" })}</span>
                {r.href ? (
                  <a href={r.href} className="hover:underline">
                    {r.name}
                  </a>
                ) : (
                  r.name
                )}
              </span>
              <span className="tabular whitespace-nowrap">{money(r.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
