"use client";

import { useEffect, useState, useTransition } from "react";
import { ExternalLink, MapPin, RefreshCw, Search } from "lucide-react";
import { getBankDetails, refreshBankDetails } from "@/app/actions";
import { btn } from "./ui";

type Loc = { address?: string; city?: string; region?: string; postal_code?: string; country?: string; store_number?: string; lat?: number; lon?: number };
type Party = { name?: string; type?: string; website?: string; logo_url?: string; confidence_level?: string };
type Plaid = {
  original_description?: string;
  merchant_name?: string;
  website?: string;
  logo_url?: string;
  location?: Loc;
  payment_channel?: string;
  authorized_date?: string;
  authorized_datetime?: string;
  datetime?: string;
  date?: string;
  personal_finance_category?: { primary?: string; detailed?: string; confidence_level?: string };
  counterparties?: Party[];
  payment_meta?: Record<string, string>;
  transaction_code?: string;
  check_number?: string;
  iso_currency_code?: string;
  statement?: Record<string, string>;
  amazon?: { orders: string[]; items: { name: string; qty: number; total: number }[] };
};

const human = (s?: string) => (s ? s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "");
const when = (s?: string) =>
  !s
    ? ""
    : /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? new Date(`${s}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })
      : new Date(s).toLocaleString([], { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const site = (u?: string) => (u ? (u.startsWith("http") ? u : `https://${u}`) : undefined);

/** Everything the bank sent about a transaction, to help place a name you don't recognize. */
export function BankDetails({ txnId }: { txnId: number }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getBankDetails>> | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void getBankDetails(txnId).then(setData);
  useEffect(load, [txnId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="text-xs text-ink-3">Loading what the bank sent…</p>;
  const d = (data.details ?? {}) as Plaid;
  const loc = d.location ?? {};
  const street = [loc.address, [loc.city, loc.region].filter(Boolean).join(", "), loc.postal_code].filter(Boolean).join(" · ");
  const mapQuery = loc.lat != null && loc.lon != null ? `${loc.lat},${loc.lon}` : [loc.address, loc.city, loc.region, loc.postal_code].filter(Boolean).join(" ");
  const described = d.original_description || data.name;
  const parties = (d.counterparties ?? []).filter((p) => p.name);
  const meta = Object.entries(d.payment_meta ?? {});
  const rows: [string, React.ReactNode][] = [
    ["On your statement", <span className="font-mono text-[13px]">{described}</span>],
    ["Merchant", d.merchant_name],
    ...parties
      .filter((p) => p.name !== d.merchant_name)
      .map((p): [string, React.ReactNode] => [human(p.type) || "Also involved", p.website ? `${p.name} (${p.website})` : p.name]),
    ["Address", street || undefined],
    ["Store number", loc.store_number],
    ["Website", d.website && (
      <a href={site(d.website)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent hover:underline">
        {d.website} <ExternalLink size={12} />
      </a>
    )],
    ["How you paid", d.payment_channel && human(d.payment_channel === "in store" ? "In person" : d.payment_channel)],
    ["Card swiped", when(d.authorized_datetime ?? d.authorized_date)],
    ["Posted", when(d.datetime ?? d.date)],
    [
      "Bank's guess",
      d.personal_finance_category &&
        `${human(d.personal_finance_category.detailed?.replace(`${d.personal_finance_category.primary}_`, "")) || human(d.personal_finance_category.primary)}${
          d.personal_finance_category.confidence_level ? ` (${human(d.personal_finance_category.confidence_level).toLowerCase()} confidence)` : ""
        }`,
    ],
    ["Check number", d.check_number],
    ...meta.map(([k, v]): [string, React.ReactNode] => [human(k), v]),
    ...Object.entries(d.statement ?? {}).map(([k, v]): [string, React.ReactNode] => [k, v]),
    ...(d.amazon
      ? [
          [
            `Amazon order${d.amazon.orders.length > 1 ? "s" : ""}`,
            d.amazon.orders.map((o, i) => (
              <span key={o}>
                {i > 0 && ", "}
                <a
                  href={`https://www.amazon.com/gp/your-account/order-details?orderID=${encodeURIComponent(o)}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 font-mono text-[13px] text-accent hover:underline"
                >
                  {o} <ExternalLink size={12} />
                </a>
              </span>
            )),
          ] as [string, React.ReactNode],
          ...d.amazon.items.map((it): [string, React.ReactNode] => [
            "Item",
            `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ""} · $${it.total.toFixed(2)}`,
          ]),
        ]
      : []),
  ];
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== "");
  const fromBankFeed = data.source === "plaid";

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-ink-2 uppercase">
        {d.logo_url && <img src={d.logo_url} alt="" className="h-5 w-5 rounded" />}
        What the bank says
      </div>
      <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-xl border border-line p-3 text-sm">
        {shown.map(([k, v], i) => (
          <div key={i} className="contents">
            <dt className="text-xs leading-5 text-ink-3">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <a
          href={`https://www.google.com/search?q=${encodeURIComponent(described)}`}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1 text-accent hover:underline"
        >
          <Search size={12} /> Search the web for this name
        </a>
        {mapQuery && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-accent hover:underline"
          >
            <MapPin size={12} /> Show on a map
          </a>
        )}
      </div>
      {!data.details && fromBankFeed && (
        <div className="mt-2 text-xs text-ink-3">
          This was synced before the app kept the bank&apos;s full details.{" "}
          <button
            className={btn.ghost + " -ml-1 inline-flex px-1 py-0 text-xs"}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await refreshBankDetails();
                setMsg(r.ok ? (r.message ?? null) : r.error);
                load();
              })
            }
          >
            <RefreshCw size={12} className={pending ? "animate-spin" : ""} /> {pending ? "Fetching from your banks…" : "Fetch details for all transactions"}
          </button>
        </div>
      )}
      {msg && <p className="mt-1 text-xs text-ink-3">{msg}</p>}
    </div>
  );
}
