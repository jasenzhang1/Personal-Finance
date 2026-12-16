import { Card, CardTitle, PageHeader } from "@/components/ui";
import { DeleteRule, PersonRow, RuleForm } from "@/components/SettingsForms";
import { getCategories, getPeople, getRules } from "@/lib/queries";

export default async function SettingsPage() {
  const [rules, categories, people] = await Promise.all([getRules(), getCategories(), getPeople()]);
  return (
    <>
      <PageHeader title="Rules & People" subtitle="Teach Ledgerly how to categorize, and who your friends are on Venmo and Zelle." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle sub="Applied to new transactions on every sync or import, and to matching history when you add one.">Categorization rules</CardTitle>
          <RuleForm categories={categories} />
          <ul className="mt-4 divide-y divide-line">
            {rules.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  Contains <b>&ldquo;{r.match_text}&rdquo;</b> → {r.icon} {r.category}
                  {r.rename_to && <span className="text-ink-3"> · rename to {r.rename_to}</span>}
                </span>
                <DeleteRule id={r.id} />
              </li>
            ))}
            {!rules.length && <li className="py-3 text-sm text-ink-3">No rules yet. Tip: when you recategorize a transaction you can create one in a click.</li>}
          </ul>
        </Card>
        <Card>
          <CardTitle sub="Aliases help match incoming payments to the right person, e.g. their @venmo handle or the name their bank shows on Zelle.">
            People
          </CardTitle>
          <div className="flex flex-col gap-2">
            {people.map((p) => (
              <PersonRow key={p.id} id={p.id} name={p.name} aliases={p.aliases} />
            ))}
            <div className="mt-2 border-t border-line pt-3">
              <PersonRow id={null} name="" aliases="" />
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
