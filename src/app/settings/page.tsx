import { EyeOff } from "lucide-react";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { DeleteRule, PersonRow, RuleForm, SuggestedRule } from "@/components/SettingsForms";
import { TagManager } from "@/components/Tags";
import { getAccounts, getCategories, getPeople, getRules, getTagsWithUsage, taggingHistory } from "@/lib/queries";
import { suggestRules } from "@/lib/suggest";

export default async function SettingsPage() {
  const [rules, categories, people, tags, history, accounts] = await Promise.all([
    getRules(),
    getCategories(),
    getPeople(),
    getTagsWithUsage(),
    taggingHistory(),
    getAccounts(),
  ]);
  const suggestions = suggestRules(history, rules).slice(0, 12);
  const hideRules = rules.filter((r) => r.hide);
  const tagRules = rules.filter((r) => !r.hide);
  const scope = (r: (typeof rules)[number]) =>
    [r.account && `in ${r.account}`, r.direction === "in" ? "money in" : r.direction === "out" ? "money out" : null].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader
        title="Tags, Rules & People"
        subtitle="Make your own expense and revenue tags, teach Ledgerly how to tag and what to hide, and tell it who your friends are."
      />
      <Card className="mb-5">
        <CardTitle sub="Rename, regroup, add or delete tags any time. Tags in the same group get a subtotal on the Monthly Summary (e.g. Food + Groceries).">
          Tags
        </CardTitle>
        <TagManager tags={tags} />
      </Card>

      {suggestions.length > 0 && (
        <Card className="mb-5">
          <CardTitle sub="Places you keep tagging the same way. Make it a rule and future ones are tagged for you.">Suggested rules</CardTitle>
          <ul className="divide-y divide-line">
            {suggestions.map((s) => (
              <li key={s.match_text} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  Always tag <b>{s.match_text}</b> as {s.icon} {s.category}
                  <span className="text-ink-3">
                    {" "}
                    · you did {s.times} times{s.wouldChange ? ` · would also retag ${s.wouldChange} other${s.wouldChange === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
                <SuggestedRule match={s.match_text} categoryId={s.category_id} label={`Always tag ${s.match_text} as ${s.category}`} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mb-5">
        <CardTitle sub="Applied to new transactions on every sync or import, and to matching history when you add one. A rule can be limited to one account, or to money in or out.">
          Rules
        </CardTitle>
        <RuleForm categories={categories} accounts={accounts.map((a) => ({ id: a.id, label: `${a.institution} · ${a.name}` }))} />
        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">
              <EyeOff size={13} /> Hide ({hideRules.length})
            </h3>
            <ul className="divide-y divide-line">
              {hideRules.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    Contains <b>&ldquo;{r.match_text}&rdquo;</b>
                    {scope(r) && <span className="text-ink-3"> · {scope(r)}</span>}
                  </span>
                  <DeleteRule id={r.id} />
                </li>
              ))}
              {!hideRules.length && <li className="py-3 text-sm text-ink-3">Nothing hidden by a rule yet.</li>}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-ink-2 uppercase">Tag ({tagRules.length})</h3>
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {tagRules.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    Contains <b>&ldquo;{r.match_text}&rdquo;</b> → {r.icon} {r.category}
                    {r.rename_to && <span className="text-ink-3"> · rename to {r.rename_to}</span>}
                    {scope(r) && <span className="text-ink-3"> · {scope(r)}</span>}
                  </span>
                  <DeleteRule id={r.id} />
                </li>
              ))}
              {!tagRules.length && <li className="py-3 text-sm text-ink-3">No tag rules yet. Tip: when you retag a transaction you can make a rule in one click.</li>}
            </ul>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle sub="Aliases help match incoming payments to the right person, e.g. their @venmo handle or the name their bank shows on Zelle.">People</CardTitle>
        <div className="flex flex-col gap-2">
          {people.map((p) => (
            <PersonRow key={p.id} id={p.id} name={p.name} aliases={p.aliases} />
          ))}
          <div className="mt-2 border-t border-line pt-3">
            <PersonRow id={null} name="" aliases="" />
          </div>
        </div>
      </Card>
    </>
  );
}
