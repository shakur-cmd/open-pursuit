// Pursuit Board (PRD §7) — v1 slice: stage tracking per pursuit.
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { updatePursuitStage } from "@/lib/actions";
import { Card, RecBadge, daysLeft } from "@/components/ui";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const STAGES = [
  "discovered",
  "reviewing",
  "bid_no_bid",
  "capture",
  "sub_outreach",
  "sub_inputs",
  "drafting",
  "review",
  "submitted",
  "won",
  "lost",
  "archived",
];

export default async function Pursuits() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const db = await getDb();
  const rows = await db
    .select({ pursuit: schema.pursuits, opp: schema.opportunities })
    .from(schema.pursuits)
    .innerJoin(schema.opportunities, eq(schema.pursuits.opportunityId, schema.opportunities.id))
    .where(eq(schema.pursuits.orgId, org.id))
    .orderBy(desc(schema.pursuits.createdAt));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Pursuit Board — {org.name}</h1>
      {rows.length === 0 ? (
        <Card>
          <p className="text-sm text-black/60">
            No pursuits yet. Start one from an <Link href="/search" className="underline">opportunity</Link>.
          </p>
        </Card>
      ) : (
        rows.map(({ pursuit, opp }) => (
          <Card key={pursuit.id} className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <Link href={`/opportunities/${opp.id}`} className="font-medium hover:underline">
                {opp.title}
              </Link>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-black/60">
                <RecBadge rec={pursuit.pursuitMode} />
                <span>{daysLeft(opp.responseDeadline)}</span>
                {opp.awardCeiling != null && <span>~${opp.awardCeiling.toLocaleString()}</span>}
                <Link href={`/workspace/${pursuit.id}`} className="font-medium text-accent underline">
                  Response Workspace →
                </Link>
              </p>
            </div>
            <form
              action={async (fd: FormData) => {
                "use server";
                await updatePursuitStage(pursuit.id, String(fd.get("stage")));
              }}
              className="flex shrink-0 items-center gap-2"
            >
              {/* key remounts the select after a stage change — React 19 resets the form to defaultValue post-action */}
              <select key={pursuit.stage} name="stage" defaultValue={pursuit.stage} className="rounded border border-black/20 px-2 py-1 text-sm">
                {STAGES.map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
                ))}
              </select>
              <button className="rounded border border-black/20 px-2 py-1 text-sm hover:bg-black/5">Move</button>
            </form>
          </Card>
        ))
      )}
    </div>
  );
}
