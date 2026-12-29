// Submission Walkthrough tab (PRD §7): ordered steps mapping proposal pieces to
// portal fields/instructions. The product never submits — official portals stay authoritative.
import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace } from "@/lib/workspace";
import {
  runWalkthroughGeneration,
  addSubmissionStep,
  toggleSubmissionStep,
  deleteSubmissionStep,
} from "@/lib/proposal-actions";
import { aiEnabled } from "@/lib/ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

export default async function SubmissionTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const canAi = await aiEnabled();
  const db = await getDb();
  const steps = await db
    .select()
    .from(schema.submissionSteps)
    .where(eq(schema.submissionSteps.pursuitId, pursuit.id))
    .orderBy(schema.submissionSteps.sortOrder, schema.submissionSteps.createdAt);
  const done = steps.filter((s) => s.status === "done").length;
  const [assessment] = await db.select().from(schema.dealAssessments).where(eq(schema.dealAssessments.pursuitId, pursuit.id));
  const quotes = await db.select().from(schema.subcontractorQuotes).where(eq(schema.subcontractorQuotes.pursuitId, pursuit.id));
  const checks = await db.select().from(schema.diligenceChecks).where(eq(schema.diligenceChecks.pursuitId, pursuit.id));
  const selected = quotes.filter((q) => q.status === "selected");
  const selectedIds = new Set(selected.map((q) => q.subcontractorId));
  const relevantChecks = checks.filter((c) => selectedIds.has(c.subcontractorId));
  const dealGates = [
    { ok: Boolean(assessment && ["bid", "conditional"].includes(assessment.decision)), text: "Deal Desk has an affirmative bid decision" },
    { ok: selected.length > 0 || pursuit.pursuitMode !== "prime_with_subs", text: "At least one delivery subcontractor is selected" },
    { ok: selected.every((q) => q.available && q.commitmentStatus !== "none"), text: "Selected subcontractors confirmed availability and commitment" },
    { ok: !relevantChecks.some((c) => c.status === "fail"), text: "No selected subcontractor has a failed diligence check" },
    { ok: selected.length === 0 || relevantChecks.length > 0 && !relevantChecks.some((c) => c.status === "pending"), text: "Selected-subcontractor diligence is complete" },
    { ok: Boolean(assessment?.primeValueAdd), text: "Prime value-add and accountability are documented" },
  ];
  const dealReady = dealGates.every((g) => g.ok);

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Commercial authorization gate</SectionTitle>
        <ul className="space-y-1 text-sm">{dealGates.map((g, i) => <li key={i} className={g.ok ? "text-accent" : "text-danger"}>{g.ok ? "✓" : "✕"} {g.text}</li>)}</ul>
        <p className="mt-2 text-xs text-black/50">{dealReady ? "Commercial controls are complete. Final human review still controls submission." : <>Submission is not commercially ready. Resolve the red items in the <Link href={`/workspace/${pursuit.id}/deal`} className="underline">Deal Desk</Link>.</>}</p>
      </Card>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionTitle>Submission walkthrough</SectionTitle>
            <p className="text-sm text-black/60">
              {steps.length === 0
                ? "Generate the step-by-step path from workspace to submitted — each step maps a proposal piece to the portal field or address the notice specifies."
                : `${done} of ${steps.length} steps done. Submission itself happens in the official portal — this walkthrough is the map, not the vehicle.`}
            </p>
          </div>
          {canAi ? (
            <form action={runWalkthroughGeneration.bind(null, pursuit.id)}>
              <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">
                {steps.length ? "Regenerate walkthrough" : "Generate walkthrough with AI"}
              </button>
            </form>
          ) : (
            <p className="text-sm text-black/50">Configure an AI provider in Settings to generate the walkthrough.</p>
          )}
        </div>
        {opp.url && (
          <p className="mt-2 text-xs text-black/50">
            Official notice:{" "}
            <a href={opp.url} target="_blank" rel="noreferrer" className="text-accent underline">
              {opp.url}
            </a>
          </p>
        )}
      </Card>

      {steps.length > 0 && (
        <ol className="space-y-2">
          {steps.map((s, i) => (
            <li key={s.id}>
              <Card className={s.status === "done" ? "opacity-60" : ""}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <form action={toggleSubmissionStep.bind(null, s.id, pursuit.id, s.status !== "done")}>
                      <button
                        className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded border text-xs ${
                          s.status === "done"
                            ? "border-accent bg-accent text-white"
                            : "border-black/30 hover:bg-black/5"
                        }`}
                        aria-label={s.status === "done" ? "mark not done" : "mark done"}
                      >
                        {s.status === "done" ? "✓" : ""}
                      </button>
                    </form>
                    <div>
                      <p className={`font-medium ${s.status === "done" ? "line-through" : ""}`}>
                        {i + 1}. {s.title}
                      </p>
                      {s.detail && <p className="mt-0.5 text-sm text-black/70">{s.detail}</p>}
                      {s.portalField && (
                        <p className="mt-1 text-xs">
                          <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent">
                            → {s.portalField}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <form action={deleteSubmissionStep.bind(null, s.id, pursuit.id)}>
                    <button className="text-xs text-black/40 hover:text-danger">remove</button>
                  </form>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}

      <Card>
        <SectionTitle>Add step manually</SectionTitle>
        <form action={addSubmissionStep.bind(null, org.id, pursuit.id)} className="flex flex-wrap items-center gap-2">
          <input name="title" required placeholder="step" className={`${inputCls} min-w-56 flex-1`} />
          <input name="detail" placeholder="detail" className={`${inputCls} min-w-48`} />
          <input name="portalField" placeholder="portal field / where" className={`${inputCls} min-w-40`} />
          <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
        </form>
        <p className="mt-2 text-xs text-black/50">
          When everything here is done and the package is exported, move the pursuit to{" "}
          <Link href="/pursuits" className="underline">submitted</Link>.
        </p>
      </Card>
    </div>
  );
}
