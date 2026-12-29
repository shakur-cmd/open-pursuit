// Budget/Pricing tab (PRD §7): line items + totals; the narrative lives in Drafts
// as the pricing_narrative section and cites these lines.
import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace, getSections } from "@/lib/workspace";
import { addBudgetLine, deleteBudgetLine } from "@/lib/proposal-actions";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

const LINE_KINDS: Record<string, string> = {
  labor: "Own labor",
  subcontractor: "Subcontractor",
  materials: "Materials",
  travel: "Travel",
  other: "Other",
};

export default async function BudgetTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const db = await getDb();
  const lines = await db
    .select()
    .from(schema.budgetLines)
    .where(eq(schema.budgetLines.pursuitId, pursuit.id))
    .orderBy(schema.budgetLines.createdAt);
  const bench = await db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, org.id));
  const subName = (id: string | null) => bench.find((s) => s.id === id)?.name;
  const sections = await getSections(pursuit.id);
  const pricingSection = sections.find((s) => s.kind === "pricing_narrative");

  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  const subTotal = lines.filter((l) => l.kind === "subcontractor").reduce((s, l) => s + l.amount, 0);
  const subShare = total > 0 ? Math.round((subTotal / total) * 100) : 0;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Totals</SectionTitle>
        <div className="flex flex-wrap gap-6 text-sm">
          <span>
            Total: <span className="font-semibold">${total.toLocaleString()}</span>
            {opp.awardCeiling != null && <span className="text-black/50"> · est. value ~${opp.awardCeiling.toLocaleString()}</span>}
          </span>
          <span>
            Subcontracted: <span className="font-semibold">${subTotal.toLocaleString()}</span> ({subShare}%)
          </span>
        </div>
        {/* Limitations-on-subcontracting guardrail (PRD §9, §20 decision 5) */}
        {opp.setAside && subShare > 50 && (
          <p className="mt-2 rounded bg-warn-soft px-2 py-1 text-xs text-warn">
            ⚠ This is a set-aside and {subShare}% of price goes to subcontractors. FAR 52.219-14 caps payments to
            non-similarly-situated subs (~50% for services). Prefer similarly-situated small-business subs or
            rebalance before bidding — verify with counsel.
          </p>
        )}
        <p className="mt-2 text-xs text-black/50">
          {pricingSection ? (
            <>
              Narrative: <Link href={`/workspace/${pursuit.id}/drafts#${pricingSection.id}`} className="underline">{pricingSection.title}</Link> in Drafts.
            </>
          ) : (
            <>Add a &quot;Pricing narrative&quot; section in the <Link href={`/workspace/${pursuit.id}/outline`} className="underline">outline</Link> to draft the price story.</>
          )}
        </p>
      </Card>

      {lines.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-black/10 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/10 text-left text-xs uppercase tracking-wide text-black/50">
                <th className="p-2">Line</th>
                <th className="p-2">Kind</th>
                <th className="p-2">Subcontractor</th>
                <th className="p-2 text-right">Amount</th>
                <th className="p-2">Notes</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-b border-black/5">
                  <td className="p-2">{l.label}</td>
                  <td className="p-2 text-xs">{LINE_KINDS[l.kind] ?? l.kind}</td>
                  <td className="p-2 text-xs">{subName(l.subcontractorId) ?? "—"}</td>
                  <td className="p-2 text-right">${l.amount.toLocaleString()}</td>
                  <td className="p-2 text-xs text-black/60">{l.notes}</td>
                  <td className="p-2 text-right">
                    <form action={deleteBudgetLine.bind(null, l.id, pursuit.id)}>
                      <button className="text-xs text-black/40 hover:text-danger">remove</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Card>
        <SectionTitle>Add line</SectionTitle>
        <form action={addBudgetLine.bind(null, org.id, pursuit.id)} className="flex flex-wrap items-center gap-2">
          <input name="label" required placeholder="line item (e.g. Grounds maintenance, monthly)" className={`${inputCls} min-w-64 flex-1`} />
          <select name="kind" className={inputCls}>
            {Object.entries(LINE_KINDS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          <select name="subcontractorId" className={inputCls}>
            <option value="">no sub</option>
            {bench.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <input name="amount" type="number" min="0" step="1" required placeholder="amount $" className={`${inputCls} w-28`} />
          <input name="notes" placeholder="notes / assumptions" className={`${inputCls} min-w-40`} />
          <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
        </form>
        <p className="mt-2 text-xs text-black/50">
          Sub pricing should come from intake answers (Outreach → responses) — cite assumptions in the notes.
        </p>
      </Card>
    </div>
  );
}
