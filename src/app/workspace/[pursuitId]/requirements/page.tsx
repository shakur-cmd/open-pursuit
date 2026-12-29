// Requirements tab (PRD §7): RFP → atomic requirement rows with source citations.
import { getWorkspace, getRequirements, REQ_CATEGORY_LABELS, REQ_STATUS_LABELS } from "@/lib/workspace";
import { runRequirementExtraction, addRequirement, deleteRequirement } from "@/lib/proposal-actions";
import { aiEnabled } from "@/lib/ai";
import { REQUIREMENT_CATEGORIES } from "@/lib/proposal-ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

export default async function RequirementsTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const canAi = await aiEnabled();
  const reqs = await getRequirements(opp.id, org.id);

  const byCategory = new Map<string, typeof reqs>();
  for (const r of reqs) {
    const list = byCategory.get(r.category) ?? [];
    list.push(r);
    byCategory.set(r.category, list);
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionTitle>Requirement extraction</SectionTitle>
            <p className="text-sm text-black/60">
              {reqs.length === 0
                ? "Turn the notice into an atomic requirement list — the compliance matrix, attachments checklist, and drafting all build on it."
                : `${reqs.length} requirements (${reqs.filter((r) => r.mandatory).length} mandatory). Re-extraction replaces AI rows; manual rows are kept.`}
            </p>
          </div>
          {canAi ? (
            <form action={runRequirementExtraction.bind(null, pursuit.id)}>
              <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">
                {reqs.length ? "Re-extract with AI" : "Extract requirements with AI"}
              </button>
            </form>
          ) : (
            <p className="text-sm text-black/50">Configure an AI provider in Settings to extract requirements.</p>
          )}
        </div>
      </Card>

      {[...byCategory.entries()].map(([category, rows]) => (
        <Card key={category}>
          <SectionTitle>
            {REQ_CATEGORY_LABELS[category] ?? category} ({rows.length})
          </SectionTitle>
          <ul className="divide-y divide-black/5">
            {rows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2">
                <div className="text-sm">
                  <p>
                    <span className={`mr-2 rounded px-1.5 py-0.5 text-xs ${r.mandatory ? "bg-red-50 text-danger" : "bg-black/5 text-black/60"}`}>
                      {r.mandatory ? "MUST" : "should"}
                    </span>
                    {r.text}
                  </p>
                  <p className="mt-0.5 text-xs text-black/50">
                    {r.sourceRef && <span>source: {r.sourceRef} · </span>}
                    {r.source === "manual" && <span>manual · </span>}
                    status: {REQ_STATUS_LABELS[r.status] ?? r.status}
                  </p>
                </div>
                <form action={deleteRequirement.bind(null, r.id, pursuit.id)}>
                  <button className="text-xs text-black/40 hover:text-danger">remove</button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      <Card>
        <SectionTitle>Add manually</SectionTitle>
        <form action={addRequirement.bind(null, org.id, opp.id, pursuit.id)} className="flex flex-wrap items-center gap-2">
          <input name="text" required placeholder="requirement text" className={`${inputCls} min-w-72 flex-1`} />
          <input name="sourceRef" placeholder="source (e.g. L.2)" className={`${inputCls} w-36`} />
          <select name="category" className={inputCls}>
            {REQUIREMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{REQ_CATEGORY_LABELS[c]}</option>
            ))}
          </select>
          <select name="mandatory" className={inputCls}>
            <option value="true">must</option>
            <option value="false">should</option>
          </select>
          <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
        </form>
      </Card>
    </div>
  );
}
