// Subcontractors tab (PRD §7): pursuit-scoped view of packages, matches, and sub inputs.
// Read-mostly — the working surfaces stay on Bench and Outreach.
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace } from "@/lib/workspace";
import { matchSubs } from "@/lib/matching";
import { RESPONSE_TOPICS } from "@/lib/ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SubcontractorsTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const db = await getDb();
  const packages = await db
    .select()
    .from(schema.workPackages)
    .where(eq(schema.workPackages.opportunityId, opp.id))
    .orderBy(schema.workPackages.createdAt);
  const bench = await db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, org.id));
  const requests = await db
    .select({ req: schema.outreachRequests, sub: schema.subcontractors })
    .from(schema.outreachRequests)
    .innerJoin(schema.subcontractors, eq(schema.outreachRequests.subcontractorId, schema.subcontractors.id))
    .where(eq(schema.outreachRequests.opportunityId, opp.id))
    .orderBy(desc(schema.outreachRequests.createdAt));
  const responses = await db
    .select({ resp: schema.subResponses, sub: schema.subcontractors })
    .from(schema.subResponses)
    .innerJoin(schema.subcontractors, eq(schema.subResponses.subcontractorId, schema.subcontractors.id))
    .where(eq(schema.subResponses.orgId, org.id))
    .orderBy(desc(schema.subResponses.createdAt));

  // Subs actually engaged on this pursuit = anyone with an outreach request against this opportunity.
  const engagedSubIds = new Set(requests.map(({ req }) => req.subcontractorId));
  const engagedResponses = responses.filter(({ resp }) => engagedSubIds.has(resp.subcontractorId));

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Work packages & bench coverage</SectionTitle>
        {packages.length === 0 ? (
          <p className="text-sm text-black/60">
            No work packages — extract them on the{" "}
            <Link href={`/opportunities/${opp.id}`} className="underline">opportunity page</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-black/5">
            {packages.map((pkg) => {
              const matches = matchSubs(pkg, opp, bench);
              return (
                <li key={pkg.id} className="py-2">
                  <p className="font-medium">{pkg.title}</p>
                  {matches.length === 0 ? (
                    <p className="text-xs text-warn">
                      No bench match — <Link href="/bench" className="underline">discover or add subs</Link>
                    </p>
                  ) : (
                    <p className="text-xs text-black/60">
                      {matches.slice(0, 3).map((m, idx) => (
                        <span key={m.sub.id}>
                          {idx > 0 && " · "}
                          {m.sub.name} ({m.score})
                        </span>
                      ))}
                      {" — "}
                      <Link href={`/outreach?opp=${opp.id}&pkg=${pkg.id}`} className="text-accent underline">
                        reach out
                      </Link>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle>Outreach on this pursuit</SectionTitle>
        {requests.length === 0 ? (
          <p className="text-sm text-black/60">
            No asks sent yet — generate them in the{" "}
            <Link href={`/outreach?opp=${opp.id}`} className="underline">Outreach Center</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm">
            {requests.map(({ req, sub }) => (
              <li key={req.id} className="flex items-baseline justify-between gap-2 py-1.5">
                <span>
                  {sub.name} <span className="text-black/50">— {req.kind.replace(/_/g, " ")}</span>
                </span>
                <span className="flex items-center gap-2 text-xs">
                  {req.dueDate && <span className="text-black/50">due {req.dueDate}</span>}
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      req.status === "responded"
                        ? "bg-accent-soft text-accent"
                        : req.status === "declined"
                          ? "bg-red-50 text-danger"
                          : "bg-black/5"
                    }`}
                  >
                    {req.status}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle>Subcontractor inputs available to drafts</SectionTitle>
        {engagedResponses.length === 0 ? (
          <p className="text-sm text-black/60">
            No structured answers yet from subs engaged on this pursuit. Intake call notes/transcripts in the{" "}
            <Link href="/outreach" className="underline">Outreach Center</Link> — extracted answers feed section
            drafts as [SUB: name] citations.
          </p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm">
            {engagedResponses.map(({ resp, sub }) => (
              <li key={resp.id} className="py-2">
                <p className="font-medium">{sub.name}</p>
                <p className="text-xs text-black/60">
                  {Object.keys(resp.extracted ?? {}).length} of {RESPONSE_TOPICS.length} topics answered
                  {resp.gaps.length > 0 && (
                    <span className="text-warn"> · missing: {resp.gaps.join(", ")}</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
