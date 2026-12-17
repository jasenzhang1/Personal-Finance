import { AlertTriangle, Info } from "lucide-react";
import { AccountMenu, AmazonOrdersForm, CsvImportForm, DemoButton, ManualAccountForm, PlaidLinkButton } from "@/components/AccountControls";
import { Badge, Card, CardTitle, InstitutionLogo, PageHeader, Progress, Stat } from "@/components/ui";
import { getAccounts, isLiability, netWorthOf, type Account } from "@/lib/queries";
import { plaidConfigured } from "@/lib/plaid";
import { money } from "@/lib/format";

const GROUPS: { label: string; types: Account["type"][] }[] = [
  { label: "Checking & savings", types: ["cash"] },
  { label: "Wallets", types: ["wallet"] },
  { label: "Credit cards", types: ["credit"] },
  { label: "Investments", types: ["investment"] },
  { label: "Loans", types: ["loan"] },
  { label: "Other assets", types: ["other"] },
];

export default async function AccountsPage() {
  const accounts = await getAccounts();
  const configured = plaidConfigured();
  const nw = netWorthOf(accounts);
  const hasDemo = accounts.some((a) => a.source === "demo");

  if (!accounts.length) {
    return (
      <>
        <PageHeader title="Welcome to Ledgerly" subtitle="Bring all your accounts together. Your data stays in a database on your own machine." />
        <div className="grid gap-5 lg:grid-cols-3">
          <Card>
            <CardTitle sub="SoFi, Bank of America, Chase, PayPal, Fidelity, Robinhood and 12,000+ more via Plaid">1. Connect your banks</CardTitle>
            <PlaidLinkButton configured={configured} />
          </Card>
          <Card>
            <CardTitle sub="For Venmo and anything Plaid can't reach">2. Import a statement</CardTitle>
            <CsvImportForm accounts={[]} />
          </Card>
          <Card>
            <CardTitle sub="A realistic sample: paychecks, rent, shared dinners, Venmo paybacks, a brokerage">Just looking?</CardTitle>
            <DemoButton mode="load" />
            <p className="mt-3 text-xs text-ink-3">Demo data is clearly marked and removable in one click.</p>
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Accounts" subtitle="Everything you own and owe, in one place." actions={<PlaidLinkButton configured={configured} />} />

      {hasDemo && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-info-bg px-4 py-3 text-sm text-info-ink">
          <span className="flex items-center gap-2">
            <Info size={16} /> You&apos;re looking at demo data. Connect or import your own accounts, then remove it.
          </span>
          <DemoButton mode="remove" />
        </div>
      )}

      <Card>
        <div className="grid grid-cols-3 gap-6">
          <Stat label="Net worth" value={money(nw.netWorth)} />
          <Stat label="Assets" value={money(nw.assets)} />
          <Stat label="Liabilities" value={money(nw.liabilities)} />
        </div>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2">
          {GROUPS.map((g) => {
            const list = accounts.filter((a) => g.types.includes(a.type));
            if (!list.length) return null;
            const total = list.filter((a) => !a.hidden).reduce((s, a) => s + a.balance, 0);
            const liability = isLiability(g.types[0]);
            return (
              <Card key={g.label} pad={false}>
                <div className="flex items-center justify-between border-b border-line px-5 py-3">
                  <h2 className="text-[15px] font-semibold">{g.label}</h2>
                  <span className="tabular text-sm font-semibold">{liability ? `−${money(total)}` : money(total)}</span>
                </div>
                <ul>
                  {list.map((a) => (
                    <li key={a.id} className={`flex items-center gap-3 border-b border-line px-5 py-3 last:border-b-0 ${a.hidden ? "opacity-50" : ""}`}>
                      <InstitutionLogo name={a.institution} size={34} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <span className="truncate">{a.name}</span>
                          {a.mask && <span className="text-xs text-ink-3">••{a.mask}</span>}
                          {a.hidden ? <Badge>Hidden</Badge> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
                          <span>{a.institution}</span>
                          <span>·</span>
                          <span>
                            {a.source === "plaid"
                              ? `Linked${a.last_synced_at ? ` · synced ${a.last_synced_at.slice(5, 16).replace("T", " ")} UTC` : ""}`
                              : a.source === "csv"
                                ? "Imported from CSV"
                                : a.source === "demo"
                                  ? "Demo"
                                  : "Manual"}
                          </span>
                        </div>
                        {a.item_error && (
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-bad-ink">
                            <AlertTriangle size={12} /> Connection needs attention ({a.item_error})
                          </div>
                        )}
                        {a.type === "credit" && a.credit_limit ? (
                          <div className="mt-1.5 flex items-center gap-2">
                            <Progress value={a.balance / a.credit_limit} tone={a.balance / a.credit_limit > 0.3 ? "warn" : "accent"} className="h-1.5 max-w-40" />
                            <span className="text-[11px] text-ink-3">
                              {Math.round((a.balance / a.credit_limit) * 100)}% of {money(a.credit_limit, { cents: false })} used
                            </span>
                          </div>
                        ) : null}
                      </div>
                      <div className="tabular text-right text-sm font-semibold">
                        {isLiability(a.type) ? `−${money(a.balance)}` : money(a.balance)}
                        {a.available_balance != null && a.type === "cash" && Math.abs(a.available_balance - a.balance) > 0.5 && (
                          <div className="text-[11px] font-normal text-ink-3">{money(a.available_balance)} available</div>
                        )}
                      </div>
                      <AccountMenu id={a.id} hidden={!!a.hidden} manual={a.source !== "plaid"} balance={a.balance} name={a.name} />
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle sub="Upload a statement export">Import CSV</CardTitle>
            <CsvImportForm accounts={accounts.filter((a) => a.source !== "plaid").map((a) => ({ id: a.id, label: `${a.institution} · ${a.name}` }))} />
          </Card>
          <Card>
            <CardTitle sub="Fill in what each Amazon charge was for. Nothing new is added.">Amazon orders</CardTitle>
            <AmazonOrdersForm />
            <p className="mt-3 text-xs text-ink-3">
              On Amazon go to <b>Account → Request Your Data</b>, pick <b>Your Orders</b>, and open the zip they email you. Matching again later is safe.
            </p>
          </Card>
          <Card>
            <CardTitle sub="Cash, a car, a 401(k) Plaid can't reach…">Add manual account</CardTitle>
            <ManualAccountForm />
          </Card>
          <Card className="text-sm text-ink-2">
            <CardTitle>About Venmo</CardTitle>
            <p>
              Venmo personal accounts can&apos;t be linked reliably through any aggregator. In the Venmo app go to <b>Me → Settings → Statements</b>, download a CSV, and
              import it here. Re-importing the same file is safe: duplicates are skipped.
            </p>
            <p className="mt-2">Venmo payments that land in your bank show up there anyway, and the reimbursement matcher recognizes them.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
