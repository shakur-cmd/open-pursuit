// Opportunity detail (PRD §7): make a pursuit decision quickly.
import Link from "next/link";
import { getActiveOrg } from "@/lib/active-org";
import { and, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema } from "@/db";
import { createPursuit, generateSummary, extractPackages, addWorkPackage, deleteWorkPackage } from "@/lib/actions";
import { aiEnabled } from "@/lib/ai";
import { matchSubs } from "@/lib/matching";
import type { ScoreFactor } from "@/lib/scoring";
import { Card, SectionTitle, RecBadge, ScorePill, daysLeft } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function OpportunityDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const org = await getActiveOrg();
  if (!org) notFound();
  const [opp] = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.id, id),eq(schema.opportunities.orgId,org.id)));
  if (!opp) notFound();
  const [pursuit] = await db.select().from(schema.pursuits).where(eq(schema.pursuits.opportunityId, id));
  const canAi = await aiEnabled();
  const snapshots = await db
    .select({id:schema.opportunitySnapshots.id,capturedAt:schema.opportunitySnapshots.capturedAt})
    .from(schema.opportunitySnapshots)
    .where(eq(schema.opportunitySnapshots.opportunityId, id))
    .orderBy(desc(schema.opportunitySnapshots.capturedAt));
  const packages = await db
    .select()
    .from(schema.workPackages)
    .where(eq(schema.workPackages.opportunityId, id))
    .orderBy(schema.workPackages.createdAt);
  const bench = await db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, opp.orgId));

  const breakdown = opp.scoreBreakdown as {
    factors?: ScoreFactor[];
    reasons?: string[];
    improvements?: string[];
    gateReasons?: string[];
  } | null;

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="md:col-span-2 space-y-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold">{opp.title}</h1>
            <RecBadge rec={opp.recommendation} />
          </div>
          <p className="mt-1 text-sm text-black/60">
            {opp.agency} · {opp.noticeType} · {daysLeft(opp.responseDeadline)}
            {opp.url && (
              <>
                {" · "}
                <a href={opp.url} target="_blank" rel="noreferrer" className="text-accent underline">
                  official notice ↗
                </a>
              </>
            )}
          </p>
        </div>

        <Card>
          <SectionTitle>AI summary</SectionTitle>
          {opp.aiSummary ? (
            <>
              <p className="whitespace-pre-wrap text-sm">{opp.aiSummary}</p>
              {canAi && (
                <form action={generateSummary.bind(null, opp.id)} className="mt-2">
                  <button className="rounded border border-black/20 px-3 py-1.5 text-sm hover:bg-black/5">Regenerate</button>
                </form>
              )}
            </>
          ) : canAi ? (
            <form action={generateSummary.bind(null, opp.id)}>
              <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">Generate summary</button>
            </form>
          ) : (
            <p className="text-sm text-black/50">Configure an AI provider in Settings to enable summaries.</p>
          )}
        </Card>

        <Card>
          <SectionTitle>Notice text</SectionTitle>
          <p className="whitespace-pre-wrap text-sm text-black/80">
            {opp.description || "No description in the API payload — open the official notice for documents."}
          </p>
        </Card>

        <Card>
          <SectionTitle>Work packages</SectionTitle>
          {packages.length === 0 && (
            <p className="mb-3 text-sm text-black/50">
              Break this notice into pieces a subcontractor could deliver, then match them against your bench.
            </p>
          )}
          {packages.map((pkg) => {
            const matches = matchSubs(pkg, opp, bench);
            return (
              <div key={pkg.id} className="border-t border-black/5 py-3 first:border-t-0 first:pt-0">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{pkg.title}</p>
                    {pkg.description && <p className="mt-0.5 text-sm text-black/60">{pkg.description}</p>}
                    {pkg.qualificationCriteria && (
                      <p className="mt-1 text-xs text-black/50">Must show: {pkg.qualificationCriteria}</p>
                    )}
                    {pkg.capabilityTags.length > 0 && (
                      <p className="mt-1 flex flex-wrap gap-1">
                        {pkg.capabilityTags.map((t) => (
                          <span key={t} className="rounded bg-black/5 px-1.5 py-0.5 text-xs">{t}</span>
                        ))}
                      </p>
                    )}
                  </div>
                  <form action={deleteWorkPackage.bind(null, pkg.id, opp.id)}>
                    <button className="text-xs text-black/40 hover:text-danger">remove</button>
                  </form>
                </div>
                <div className="mt-2 text-sm">
                  {matches.length === 0 ? (
                    <p className="text-xs text-warn">
                      No bench match — <Link href="/bench" className="underline">add subcontractors</Link> or discover some (Wave 2).
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {matches.slice(0, 3).map((m) => (
                        <li key={m.sub.id} className="flex items-baseline justify-between gap-2 text-xs">
                          <span>
                            <Link href="/bench" className="font-medium hover:underline">{m.sub.name}</Link>
                            <span className="text-black/50"> — {m.reasons.join("; ")}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="rounded bg-black/5 px-1.5 py-0.5">{m.score}</span>
                            <Link
                              href={`/outreach?sub=${m.sub.id}&opp=${opp.id}&pkg=${pkg.id}`}
                              className="text-accent underline"
                            >
                              reach out
                            </Link>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-black/5 pt-3">
            {canAi ? (
              <form action={extractPackages.bind(null, opp.id)}>
                <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">
                  {packages.length ? "Re-extract with AI" : "Extract work packages with AI"}
                </button>
              </form>
            ) : (
              <p className="text-sm text-black/50">Configure an AI provider in Settings to extract work packages.</p>
            )}
            <details>
              <summary className="cursor-pointer text-sm text-black/60">Add manually</summary>
              <form action={addWorkPackage.bind(null, opp.orgId, opp.id)} className="mt-2 flex flex-wrap gap-2">
                <input name="title" placeholder="title" required className="rounded border border-black/20 px-2 py-1 text-sm" />
                <input name="description" placeholder="description" className="rounded border border-black/20 px-2 py-1 text-sm" />
                <input name="capabilityTags" placeholder="tags, comma-separated" className="rounded border border-black/20 px-2 py-1 text-sm" />
                <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
              </form>
            </details>
          </div>
        </Card>

        {snapshots.length > 0 && (
          <Card>
            <SectionTitle>Amendment history</SectionTitle>
            <ul className="text-sm text-black/60">
              {snapshots.map((s) => (
                <li key={s.id}>Snapshot captured {s.capturedAt.toLocaleString()}</li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="space-y-4">
        <Card>
          <SectionTitle>Fit</SectionTitle>
          <div className="flex items-center gap-2">
            <ScorePill score={opp.fitScore} future={opp.futureFitScore} />
            {opp.eligibilityGate && <span className="text-xs text-black/50">gate: {opp.eligibilityGate.replace("_", " ")}</span>}
          </div>
          {breakdown?.gateReasons && breakdown.gateReasons.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-danger">
              {breakdown.gateReasons.map((r, i) => <li key={i}>• {r}</li>)}
            </ul>
          )}
          {breakdown?.factors && (
            <table className="mt-3 w-full text-xs">
              <tbody>
                {breakdown.factors.map((f) => (
                  <tr key={f.key} className="border-t border-black/5">
                    <td className="py-1 pr-2">{f.label}</td>
                    <td className="py-1 text-right font-medium">{f.points}/{f.max}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {breakdown?.improvements && breakdown.improvements.length > 0 && (
            <>
              <p className="mt-3 text-xs font-medium text-black/50">What would improve the score</p>
              <ul className="mt-1 space-y-1 text-xs text-black/60">
                {breakdown.improvements.map((r, i) => <li key={i}>• {r}</li>)}
              </ul>
            </>
          )}
        </Card>

        <Card>
          <SectionTitle>Key facts</SectionTitle>
          <dl className="space-y-1 text-sm">
            {[
              ["Source", opp.source === "samgov" ? "SAM.gov" : opp.source === "grantsgov" ? "Grants.gov" : "Manual"],
              ["Set-aside", opp.setAside ?? "none stated"],
              ["NAICS", opp.naicsCode ?? "—"],
              ["PSC", opp.pscCode ?? "—"],
              ["Place of performance", opp.placeOfPerformanceState ?? "—"],
              ["Posted", opp.postedDate ?? "—"],
              ["Deadline", opp.responseDeadline?.toLocaleString() ?? "—"],
              ["Value", opp.awardCeiling != null ? `~$${opp.awardCeiling.toLocaleString()}` : "not stated"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="text-black/50">{k}</dt>
                <dd className="text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <SectionTitle>Act</SectionTitle>
          {pursuit ? (
            <Link
              href={`/workspace/${pursuit.id}`}
              className="block w-full rounded bg-accent px-3 py-2 text-center text-sm text-white"
            >
              Open Response Workspace →
            </Link>
          ) : (
            <form action={createPursuit.bind(null, opp.orgId, opp.id, opp.recommendation)}>
              <button className="w-full rounded bg-accent px-3 py-2 text-sm text-white">
                Start pursuit ({opp.recommendation?.replace(/_/g, " ") ?? "review"})
              </button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
