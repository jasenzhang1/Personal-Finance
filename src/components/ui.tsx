import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { money } from "@/lib/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className, pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return <section className={clsx("rounded-2xl border border-line bg-surface", pad && "p-5", className)}>{children}</section>;
}

export function CardTitle({ children, action, sub }: { children: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-[15px] font-semibold">{children}</h2>
        {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-xs font-medium text-accent hover:underline">
      {children}
    </Link>
  );
}

/** A colored amount: inflows green with a +, outflows in normal ink. */
export function Amount({ value, className, plain }: { value: number; className?: string; plain?: boolean }) {
  return (
    <span className={clsx("tabular whitespace-nowrap", !plain && value > 0.004 && "text-pos", className)}>
      {money(value, { sign: !plain })}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "pos" | "neg";
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="text-xs font-medium tracking-wide text-ink-2 uppercase">{label}</div>
      <div className={clsx("mt-1.5 text-2xl font-semibold tracking-tight", tone === "pos" && "text-pos")}>{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-3">{hint}</div>}
      {children}
    </div>
  );
}

export function Delta({ value, inverse, suffix = "vs last month" }: { value: number | null; inverse?: boolean; suffix?: string }) {
  if (value == null || !Number.isFinite(value)) return null;
  const good = inverse ? value < 0 : value > 0;
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span className={clsx("font-semibold", good ? "text-good-ink" : "text-bad-ink")}>
        {value > 0 ? "▲" : value < 0 ? "▼" : "•"} {Math.abs(value * 100).toFixed(0)}%
      </span>
      <span className="text-ink-3">{suffix}</span>
    </span>
  );
}

const BADGE = {
  good: "bg-good-bg text-good-ink",
  warn: "bg-warn-bg text-warn-ink",
  bad: "bg-bad-bg text-bad-ink",
  info: "bg-info-bg text-info-ink",
  muted: "bg-muted text-ink-2",
};
export function Badge({ tone = "muted", children, className }: { tone?: keyof typeof BADGE; children: ReactNode; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", BADGE[tone], className)}>
      {children}
    </span>
  );
}

export function Progress({ value, tone = "accent", className }: { value: number; tone?: "accent" | "warn" | "bad" | "good"; className?: string }) {
  const color = { accent: "bg-s1", warn: "bg-[#fbb315]", bad: "bg-[#dc3c3d]", good: "bg-[#0aac23]" }[tone];
  return (
    <div className={clsx("h-2 w-full overflow-hidden rounded-full bg-track", className)}>
      <div className={clsx("h-full rounded-full transition-all", color)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
      <div className="text-sm font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accent-ink hover:opacity-90 disabled:opacity-50 cursor-pointer",
  secondary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium hover:bg-hover disabled:opacity-50 cursor-pointer",
  ghost: "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-50 cursor-pointer",
  danger:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-bad-ink hover:bg-bad-bg disabled:opacity-50 cursor-pointer",
};

export const select =
  "rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm focus:border-accent focus:outline-none cursor-pointer";

export const input =
  "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm placeholder:text-ink-3 focus:border-accent focus:outline-none";

export function Segmented({ items, active }: { items: { href: string; label: ReactNode; key: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-sm">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          className={clsx(
            "rounded-md px-3 py-1.5 font-medium whitespace-nowrap",
            i.key === active ? "bg-muted text-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {i.label}
        </Link>
      ))}
    </div>
  );
}

export function MonthNav({ month, basePath, label, extra = "" }: { month: string; basePath: string; label: string; extra?: string }) {
  const [y, m] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  return (
    <div className="inline-flex items-center rounded-lg border border-line bg-surface text-sm">
      <Link href={`${basePath}?month=${prev}${extra}`} className="px-2.5 py-1.5 text-ink-2 hover:text-ink" aria-label="Previous month">
        ‹
      </Link>
      <span className="min-w-28 px-1 text-center font-medium">{label}</span>
      <Link href={`${basePath}?month=${next}${extra}`} className="px-2.5 py-1.5 text-ink-2 hover:text-ink" aria-label="Next month">
        ›
      </Link>
    </div>
  );
}

export function InstitutionLogo({ name, size = 32 }: { name: string; size?: number }) {
  const known: Record<string, [string, string]> = {
    sofi: ["#00a2c7", "So"],
    "bank of america": ["#dc1431", "BA"],
    venmo: ["#008cff", "V"],
    paypal: ["#003087", "P"],
    fidelity: ["#368727", "F"],
    robinhood: ["#1e8c3c", "R"],
    chase: ["#117aca", "C"],
    nelnet: ["#5a3e99", "N"],
    "wells fargo": ["#d71e28", "WF"],
    "capital one": ["#004977", "C1"],
    amex: ["#016fd0", "Ax"],
    "american express": ["#016fd0", "Ax"],
    schwab: ["#00a0df", "S"],
    vanguard: ["#96151d", "V"],
  };
  const k = Object.keys(known).find((n) => name.toLowerCase().includes(n));
  const [bg, txt] = k ? known[k] : ["#6b7280", name.replace(/[^A-Za-z]/g, "").slice(0, 2) || "?"];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ background: bg, width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {txt}
    </span>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const colors = ["#257de0", "#f47230", "#00b894", "#6a4ce2", "#ee7fac", "#008a17", "#f2a600", "#ec4647"];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ background: colors[h % colors.length], width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials}
    </span>
  );
}
