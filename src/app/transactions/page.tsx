import { PageHeader } from "@/components/ui";
import { TransactionsView } from "@/components/TransactionsView";
import { getAccounts, getCategories, getPeople, listClaims, listTransactions, TXN_VIEWS, unlinkedPaybacks, type TxnFilter, type TxnView } from "@/lib/queries";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const categories = await getCategories();
  // Links from elsewhere (a tag, a search, one transaction) may not say which table: pick the one that has it.
  const linkedTag = sp.category ? categories.find((c) => c.id === Number(sp.category)) : undefined;
  const view: TxnView = TXN_VIEWS.includes(sp.view as TxnView)
    ? (sp.view as TxnView)
    : linkedTag
      ? linkedTag.kind === "expense" || linkedTag.kind === "reimbursement" ? "expenses" : linkedTag.kind === "income" ? "revenue" : "other"
      : sp.type === "unlinked"
        ? "expenses"
        : sp.open || sp.q || sp.type === "in"
        ? "all"
        : "expenses";
  const filter: TxnFilter & { view: TxnView } = {
    view,
    q: sp.q || undefined,
    account: sp.account ? Number(sp.account) : undefined,
    category: sp.category ? Number(sp.category) : undefined,
    month: sp.month || undefined,
    type: (sp.type as TxnFilter["type"]) || undefined,
    limit: 1000,
  };
  const [txns, accounts, people, claims, paybacks] = await Promise.all([
    listTransactions(filter),
    getAccounts(),
    getPeople(),
    listClaims(),
    unlinkedPaybacks(),
  ]);
  return (
    <>
      <PageHeader title="Expenses & Revenue" subtitle="Click an item, place or tag to change it right in the table. Click anywhere else on a row to split it with friends, link a payback or make a rule." />
      <TransactionsView
        txns={txns}
        categories={categories}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, institution: a.institution }))}
        people={people.map((p) => p.name)}
        claims={claims}
        paybacks={paybacks}
        filter={{ ...filter, open: sp.open ? Number(sp.open) : undefined }}
      />
    </>
  );
}
