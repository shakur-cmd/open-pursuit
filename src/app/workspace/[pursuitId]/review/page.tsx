// Review tab (PRD §7): human review workflow (status/owner/due/comments) plus the
// two AI checks — compliance against requirements and evaluator red-team (PRD §10).
import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace, getSections, SECTION_STATUS_LABELS } from "@/lib/workspace";
import {
  updateSectionAssignment,
  addComment,
  resolveComment,
  runComplianceCheck,
  runEvaluatorReview,
  setSectionStatus,
} from "@/lib/proposal-actions";
import { aiEnabled } from "@/lib/ai";
import type { EvaluatorReview } from "@/lib/proposal-ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-xs";

type ComplianceOutput = Array<{ requirementId: string; text: string; verdict: string; note: string }>;

const VERDICT_STYLES: Record<string, string> = {
  addressed: "bg-accent-soft text-accent",
  partial: "bg-warn-soft text-warn",
  missing: "bg-red-50 text-danger",
};

export default async function ReviewTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, org } = await getWorkspace(pursuitId);
  const canAi = await aiEnabled();
  const db = await getDb();
  const sections = await getSections(pursuit.id);
  const comments = sections.length
    ? await db
        .select()
        .from(schema.sectionComments)
        .where(inArray(schema.sectionComments.sectionId, sections.map((s) => s.id)))
        .orderBy(schema.sectionComments.createdAt)
    : [];
  const runs = await db
    .select()
    .from(schema.reviewRuns)
    .where(eq(schema.reviewRuns.pursuitId, pursuit.id))
    .orderBy(desc(schema.reviewRuns.createdAt));
  const latestCompliance = runs.find((r) => r.kind === "compliance");
  const latestEvaluator = runs.find((r) => r.kind === "evaluator");
  const drafted = sections.filter((s) => s.content);
  const openFlags = sections.reduce((n, s) => n + s.flags.length, 0);

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>AI checks</SectionTitle>
        <div className="flex flex-wrap items-center gap-3">
          {canAi ? (
            <>
              <form action={runComplianceCheck.bind(null, pursuit.id)}>
                <button className="rounded bg-accent px-3 py-1.5 text-sm text-white" disabled={drafted.length === 0}>
                  Run compliance check
                </button>
              </form>
              <form action={runEvaluatorReview.bind(null, pursuit.id)}>
                <button className="rounded bg-accent px-3 py-1.5 text-sm text-white" disabled={drafted.length === 0}>
                  Run evaluator review
                </button>
              </form>
            </>
          ) : (
            <p className="text-sm text-black/50">Configure an AI provider in Settings to run reviews.</p>
          )}
          <p className="text-xs text-black/50">
            {drafted.length === 0
              ? "Draft sections first — reviews judge what is on the page."
              : `${drafted.length} drafted sections · ${openFlags} open draft flags`}
          </p>
        </div>
      </Card>

      {latestCompliance && (
        <Card>
          <SectionTitle>
            Compliance check · {latestCompliance.createdAt.toLocaleString()}
          </SectionTitle>
          <p className="mb-2 text-xs text-black/50">
            Verdicts were applied to the <Link href={`/workspace/${pursuit.id}/matrix`} className="underline">matrix</Link>{" "}
            (N/A rows untouched) — override there if the reviewer is wrong.
          </p>
          <ul className="divide-y divide-black/5 text-sm">
            {(latestCompliance.output as ComplianceOutput).map((v, i) => (
              <li key={i} className="flex items-start gap-2 py-1.5">
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${VERDICT_STYLES[v.verdict] ?? "bg-black/5"}`}>
                  {v.verdict}
                </span>
                <span className="min-w-0">
                  {v.text}
                  <span className="block text-xs text-black/50">{v.note}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {latestEvaluator && (
        <Card>
          <SectionTitle>
            Evaluator review · {latestEvaluator.createdAt.toLocaleString()}
          </SectionTitle>
          {(
            [
              ["Strengths", "strengths", "text-accent"],
              ["Weaknesses", "weaknesses", "text-danger"],
              ["Risks", "risks", "text-warn"],
              ["Recommendations", "recommendations", "text-black/70"],
            ] as const
          ).map(([label, key, cls]) => {
            const items = (latestEvaluator.output as EvaluatorReview)[key] ?? [];
            if (items.length === 0) return null;
            return (
              <div key={key} className="mt-2 first:mt-0">
                <p className={`text-xs font-semibold uppercase tracking-wide ${cls}`}>{label}</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {items.map((s, i) => (
                    <li key={i}>• {s}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-black/50">Section review</h2>
        {sections.length === 0 && (
          <Card>
            <p className="text-sm text-black/60">
              No sections yet — build the <Link href={`/workspace/${pursuit.id}/outline`} className="underline">outline</Link> first.
            </p>
          </Card>
        )}
        {sections.map((s) => {
          const sectionComments = comments.filter((c) => c.sectionId === s.id);
          const open = sectionComments.filter((c) => !c.resolvedAt);
          // date-only string compare — new Date("YYYY-MM-DD") is UTC midnight, which
          // reads as "overdue" all day on the due date itself in US timezones
          const today = new Date().toLocaleDateString("sv"); // sv locale = YYYY-MM-DD
          const overdue = s.dueDate && s.status !== "approved" && s.dueDate < today;
          return (
            <Card key={s.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  <Link href={`/workspace/${pursuit.id}/drafts#${s.id}`} className="hover:underline">
                    {s.title}
                  </Link>
                  <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{SECTION_STATUS_LABELS[s.status] ?? s.status}</span>
                  {s.flags.length > 0 && (
                    <span className="ml-2 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-warn">
                      {s.flags.length} flags
                    </span>
                  )}
                  {overdue && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs text-danger">overdue</span>}
                </p>
                {/* owner + due date; status changes live here too so review happens in one place */}
                <form
                  key={`${s.owner}|${s.dueDate}`}
                  action={updateSectionAssignment.bind(null, s.id, pursuit.id)}
                  className="flex items-center gap-2"
                >
                  <input name="owner" defaultValue={s.owner ?? ""} placeholder="owner" className={`${inputCls} w-24`} />
                  <input name="dueDate" type="date" defaultValue={s.dueDate ?? ""} className={inputCls} />
                  <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Assign</button>
                </form>
                <form key={`st-${s.status}`} action={setSectionStatus.bind(null, s.id, pursuit.id)} className="flex items-center gap-2">
                  <select name="status" defaultValue={s.status} className={inputCls}>
                    {Object.entries(SECTION_STATUS_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                  <input type="hidden" name="blockedReason" value={s.blockedReason ?? ""} />
                  <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Set</button>
                </form>
              </div>

              {sectionComments.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {sectionComments.map((c) => (
                    <li key={c.id} className={`flex items-start justify-between gap-2 rounded px-2 py-1 ${c.resolvedAt ? "bg-black/[.03] text-black/40" : "bg-warn-soft/60"}`}>
                      <span>
                        <span className="text-xs font-medium">{c.author}:</span> {c.body}
                        {c.resolvedAt && <span className="ml-1 text-xs">(resolved)</span>}
                      </span>
                      {!c.resolvedAt && (
                        <form action={resolveComment.bind(null, c.id, pursuit.id)}>
                          <button className="shrink-0 text-xs underline">resolve</button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form action={addComment.bind(null, s.id, pursuit.id, org.id)} className="mt-2 flex gap-2">
                <input name="body" required placeholder={open.length ? `comment (${open.length} open)` : "add a review comment"} className={`${inputCls} flex-1`} />
                <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Comment</button>
              </form>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
