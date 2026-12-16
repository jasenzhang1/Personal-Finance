"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  ListChecks,
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  ChartColumnStacked,
  Handshake,
  LayoutDashboard,
  Landmark,
  LineChart,
  Menu,
  PiggyBank,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { syncNow } from "@/app/actions";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Expenses & Revenue", icon: ArrowLeftRight },
  { href: "/summary", label: "Monthly Summary", icon: ChartColumnStacked },
  { href: "/cash-flow", label: "Cash Flow", icon: BarChart3 },
  { href: "/reimbursements", label: "Reimbursements", icon: Handshake, badge: "reimb" },
  { href: "/investments", label: "Investments", icon: LineChart },
  { href: "/budgets", label: "Budgets", icon: PiggyBank },
  { href: "/recurring", label: "Recurring", icon: CalendarClock },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/check", label: "Check everything", icon: ListChecks },
  { href: "/settings", label: "Tags & Rules", icon: Settings },
] as const;

export function Sidebar({ counts, canSync }: { counts: { reimb: number }; canSync: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  const nav = (
    <nav className="flex flex-col gap-0.5">
      {NAV.map(({ href, label, icon: Icon, ...rest }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        const badge = "badge" in rest ? counts[rest.badge] : 0;
        return (
          <Link
            key={href}
            href={href}
            onClick={() => setOpen(false)}
            className={clsx(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
              active ? "bg-surface text-ink shadow-[0_0_0_1px_var(--border)]" : "text-ink-2 hover:bg-hover hover:text-ink",
            )}
          >
            <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
            <span className="flex-1">{label}</span>
            {badge > 0 && (
              <span className="rounded-full bg-warn-bg px-1.5 text-[11px] font-semibold text-warn-ink" title={`${badge} awaiting payback`}>
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const footer = canSync && (
    <div className="mt-auto px-1 pt-4">
      <button
        onClick={() =>
          start(async () => {
            const r = await syncNow();
            setMsg(r.ok ? r.message ?? "Up to date" : r.error);
            router.refresh();
          })
        }
        disabled={pending}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-hover hover:text-ink"
      >
        <RefreshCw size={15} className={clsx(pending && "animate-spin")} />
        {pending ? "Syncing…" : "Sync accounts"}
      </button>
      {msg && <p className="px-3 text-[11px] text-ink-3">{msg}</p>}
    </div>
  );

  const brand = (
    <Link href="/" className="flex items-center gap-2 px-3 py-1">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-sm font-bold text-accent-ink">L</span>
      <span className="text-[17px] font-semibold tracking-tight">Ledgerly</span>
    </Link>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r border-line px-3 py-5 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-page/90 px-4 py-3 backdrop-blur lg:hidden">
        {brand}
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-hover" aria-label="Open menu">
          <Menu size={20} />
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col gap-6 bg-page px-3 py-5 shadow-xl">
            <div className="flex items-center justify-between">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 hover:bg-hover" aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            {nav}
            {footer}
          </div>
        </div>
      )}
    </>
  );
}
