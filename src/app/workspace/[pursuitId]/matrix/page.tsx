// Compliance Matrix tab (PRD §7): requirement → owner, status, response section, notes.
import Link from "next/link";
import {
  getWorkspace,
  getRequirements,
  getSections,
  REQ_CATEGORY_LABELS,
  REQ_STATUS_LABELS,
} from "@/lib/workspace";
import { updateRequirementRow } from "@/lib/proposal-actions";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, string> = {
  not_started: "bg-black/5 text-black/60",
  in_progress: "bg-warn-soft text-warn",
  addressed: "bg-accent-soft text-accent",
  na: "bg-black/5 text-black/40",
};

export default async function MatrixTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const reqs = await getRequirements(opp.id, org.id);
  const sections = await getSections(pursuit.id);

  const mandatory = reqs.filter((r) => r.mandatory && r.status !== "na");
  const addressed = mandatory.filter((r) => r.status === "addressed");

  if (reqs.length === 0) {
    return (
      <Card>
        <p className="text-sm text-black/60">
          No requirements yet — extract them on the{" "}
          <Link href={`/workspace/${pursuit.id}/requirements`} className="underline">Requirements tab</Link> first.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Coverage</SectionTitle>
        <p className="text-sm">
          <span className={`font-semibold ${addressed.length === mandatory.length ? "text-accent" : ""}`}>
            {addressed.length} of {mandatory.length}
          </span>{" "}
          mandatory requirements addressed
          {sections.length === 0 && (
            <span className="text-black/50">
              {" "}— link rows to sections once the <Link href={`/workspace/${pursuit.id}/outline`} className="underline">outline</Link> exists
            </span>
          )}
        </p>
      </Card>

      <div className="overflow-x-auto rounded-lg border border-black/10 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-black/10 text-left text-xs uppercase tracking-wide text-black/50">
              <th className="p-2">#</th>
              <th className="p-2">Requirement</th>
              <th className="p-2">Category</th>
              <th className="p-2">Owner</th>
              <th className="p-2">Response section</th>
              <th className="p-2">Status</th>
              <th className="p-2">Notes</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {reqs.map((r, i) => (
              <tr key={r.id} className="border-b border-black/5 align-top">
                <td className="p-2 text-xs text-black/50">
                  R-{i + 1}
                  {r.mandatory && <span className="block font-medium text-danger">must</span>}
                </td>
                <td className="max-w-md p-2">
                  {r.text}
                  {r.sourceRef && <span className="block text-xs text-black/40">{r.sourceRef}</span>}
                </td>
                <td className="p-2 text-xs">{REQ_CATEGORY_LABELS[r.category] ?? r.category}</td>
                {/* One form per row; key remounts after save so React 19 resets to fresh defaults */}
                <td colSpan={5} className="p-0">
                  <form key={`${r.status}|${r.owner}|${r.proposalSectionId}|${r.notes}`} action={updateRequirementRow.bind(null, r.id, pursuit.id)} className="flex w-full items-start gap-2 p-2">
                    <input name="owner" defaultValue={r.owner ?? ""} placeholder="owner" className="w-24 rounded border border-black/20 px-1.5 py-1 text-xs" />
                    <select name="proposalSectionId" defaultValue={r.proposalSectionId ?? ""} className="w-40 rounded border border-black/20 px-1.5 py-1 text-xs">
                      <option value="">— none —</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                    <select name="status" defaultValue={r.status} className={`rounded px-1.5 py-1 text-xs ${STATUS_STYLES[r.status] ?? ""}`}>
                      {Object.entries(REQ_STATUS_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select>
                    <input name="notes" defaultValue={r.notes ?? ""} placeholder="notes" className="min-w-24 flex-1 rounded border border-black/20 px-1.5 py-1 text-xs" />
                    <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Save</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
