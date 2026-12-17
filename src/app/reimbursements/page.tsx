import { PageHeader } from "@/components/ui";
import { ReimbursementsBoard } from "@/components/ReimbursementsBoard";
import { candidatePayments, listClaims, matchSuggestions, unlinkedPaybacks } from "@/lib/queries";

export default async function ReimbursementsPage({ searchParams }: { searchParams: Promise<{ tab?: string; person?: string }> }) {
  const sp = await searchParams;
  const [claims, suggestions, payments, paybacks] = await Promise.all([listClaims(), matchSuggestions(), candidatePayments(), unlinkedPaybacks()]);
  return (
    <>
      <PageHeader
        title="Reimbursements"
        subtitle="Money you fronted for friends, who still owes you, and which payments settled what."
      />
      <ReimbursementsBoard claims={claims} suggestions={suggestions} payments={payments} paybacks={paybacks} tab={sp.tab ?? "open"} person={sp.person} />
    </>
  );
}
