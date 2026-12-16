"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";
import { fmtDate, money, moneyCompact, monthLabel } from "@/lib/format";

const axisTick = { fill: "var(--ink-3)", fontSize: 11 };

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string; dashed?: boolean }[] }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color && (
              <span
                className="inline-block h-2 w-2 rounded-sm"
                style={{ background: r.dashed ? "transparent" : r.color, border: r.dashed ? `1.5px dashed ${r.color}` : undefined }}
              />
            )}
            {r.label}
          </span>
          <span className="tabular font-medium">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          {i.dashed ? (
            <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- monthly in vs out */

export function CashFlowChart({ data, height = 260 }: { data: { month: string; income: number; spending: number; net: number }[]; height?: number }) {
  return (
    <div>
      <Legend
        items={[
          { label: "Income", color: "var(--series-1)" },
          { label: "Spending (your share)", color: "var(--series-2)" },
        ]}
      />
      <div style={{ height }} className="mt-3">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="month" tickFormatter={(m) => monthLabel(m)} tick={axisTick} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
            <YAxis tickFormatter={(v) => moneyCompact(v)} tick={axisTick} axisLine={false} tickLine={false} width={52} />
            <Tooltip
              cursor={{ fill: "var(--surface-hover)" }}
              content={(p: TooltipContentProps<ValueType, NameType>) => {
                const d = p.payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!p.active || !d) return null;
                return (
                  <TipBox
                    title={monthLabel(d.month, true)}
                    rows={[
                      { label: "Income", value: money(d.income), color: "var(--series-1)" },
                      { label: "Spending", value: money(d.spending), color: "var(--series-2)" },
                      { label: d.net >= 0 ? "Saved" : "Overspent", value: money(Math.abs(d.net)) },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="income" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Bar dataKey="spending" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- balance over time */

export function BalanceChart({
  data,
  height = 220,
  label = "Net worth",
  color = "var(--series-1)",
}: {
  data: { date: string; value: number }[];
  height?: number;
  label?: string;
  color?: string;
}) {
  if (data.length < 2) return <div className="flex items-center justify-center text-sm text-ink-3" style={{ height }}>History builds up as accounts sync daily.</div>;
  const min = Math.min(...data.map((d) => d.value));
  const max = Math.max(...data.map((d) => d.value));
  const pad = (max - min) * 0.15 || Math.abs(max) * 0.05 || 100;
  const id = `g${label.replace(/\W/g, "")}`;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis
            dataKey="date"
            tickFormatter={(d) => fmtDate(d)}
            tick={axisTick}
            axisLine={{ stroke: "var(--axis)" }}
            tickLine={false}
            minTickGap={40}
          />
          <YAxis
            domain={[Math.floor(min - pad), Math.ceil(max + pad)]}
            tickFormatter={(v) => moneyCompact(v)}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ stroke: "var(--axis)", strokeDasharray: "3 3" }}
            content={(p: TooltipContentProps<ValueType, NameType>) => {
              const d = p.payload?.[0]?.payload as { date: string; value: number } | undefined;
              if (!p.active || !d) return null;
              return <TipBox title={fmtDate(d.date, { month: "short", day: "numeric", year: "numeric" })} rows={[{ label, value: money(d.value), color }]} />;
            }}
          />
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#${id})`} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---------------------------------------------------------------- this month vs last month */

export function SpendingPaceChart({
  data,
  height = 200,
}: {
  data: { day: number; current: number | null; previous: number | null }[];
  height?: number;
}) {
  return (
    <div>
      <Legend
        items={[
          { label: "This month", color: "var(--series-1)" },
          { label: "Last month", color: "var(--ink-3)", dashed: true },
        ]}
      />
      <div style={{ height }} className="mt-3">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="day" tick={axisTick} axisLine={{ stroke: "var(--axis)" }} tickLine={false} ticks={[1, 8, 15, 22, 29]} />
            <YAxis tickFormatter={(v) => moneyCompact(v)} tick={axisTick} axisLine={false} tickLine={false} width={52} />
            <Tooltip
              cursor={{ stroke: "var(--axis)", strokeDasharray: "3 3" }}
              content={(p: TooltipContentProps<ValueType, NameType>) => {
                const d = p.payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!p.active || !d) return null;
                const rows = [];
                if (d.current != null) rows.push({ label: "This month", value: money(d.current), color: "var(--series-1)" });
                if (d.previous != null) rows.push({ label: "Last month", value: money(d.previous), color: "var(--ink-3)", dashed: true });
                return <TipBox title={`Day ${d.day}`} rows={rows} />;
              }}
            />
            <Line type="monotone" dataKey="previous" stroke="var(--ink-3)" strokeWidth={2} strokeDasharray="4 4" dot={false} connectNulls />
            <Line type="monotone" dataKey="current" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
