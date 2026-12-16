import { PageHeader } from "@/components/ui";
import { TransactionsView } from "@/components/TransactionsView";
import { getAccounts, getCategories, getPeople, listClaims, listTransactions, type TxnFilter } from "@/lib/queries";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const filter: TxnFilter = {
    q: sp.q || undefined,
    account: sp.account ? Number(sp.account) : undefined,
    category: sp.category ? Number(sp.category) : undefined,
    month: sp.month || undefined,
    type: (sp.type as TxnFilter["type"]) || undefined,
    limit: 1000,
  };
  const [txns, categories, accounts, people, claims] = await Promise.all([
    listTransactions(filter),
    getCategories(),
    getAccounts(),
    getPeople(),
    listClaims(),
  ]);
  return (
    <>
      <PageHeader title="Transactions" subtitle="Click any transaction to recategorize it, add notes, or split it with friends." />
      <TransactionsView
        txns={txns}
        categories={categories}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, institution: a.institution }))}
        people={people.map((p) => p.name)}
        claims={claims}
        filter={{ ...filter, open: sp.open ? Number(sp.open) : undefined }}
      />
    </>
  );
}
