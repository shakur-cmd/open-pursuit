// Dashboard (PRD §7): what needs attention today.
import Link from "next/link";
import { isNull, notInArray, or, and, desc, eq, gte, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { profileFlags, readinessProgress } from "@/lib/readiness";
import { Card, SectionTitle, MatchCard } from "@/components/ui";
import { samBudgetStatus } from "@/lib/samgov";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const org = await getActiveOrg();
  if (!org) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-2xl font-semibold">Welcome to your pursuit workspace</h1>
        <p className="mt-2 text-black/60">
          Start by creating your first entity. Everything else — readiness, opportunity search, fit
          scoring — hangs off it. Nothing is required up front; the app flags what&apos;s missing as
          you go.
        </p>
        <Link href="/onboarding" className="mt-6 inline-block rounded bg-accent px-4 py-2 text-white">
          Start onboarding
        </Link>
      </div>
    );
  }

  const db = await getDb();
  const now = new Date();
  const in14 = new Date(Date.now() + 14 * 86_400_000);

  const deadlines = await db
    .select()
    .from(schema.opportunities)
    .where(
      and(
        eq(schema.opportunities.orgId, org.id),
        eq(schema.opportunities.active,true), isNotNull(schema.opportunities.responseDeadline),
        gte(schema.opportunities.responseDeadline, now),
        lte(schema.opportunities.responseDeadline, in14)
      )
    )
    .orderBy(schema.opportunities.responseDeadline)
    .limit(6);

  const topMatches = await db
    .select()
    .from(schema.opportunities)
    .where(and(eq(schema.opportunities.orgId, org.id), eq(schema.opportunities.active,true), or(isNull(schema.opportunities.responseDeadline),gte(schema.opportunities.responseDeadline,now)), isNotNull(schema.opportunities.fitScore)))
    .orderBy(desc(schema.opportunities.fitScore))
    .limit(4);

  const pursuits = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.orgId, org.id), notInArray(schema.pursuits.stage,["won","lost","archived"])));
  const alerts = await db
    .select()
    .from(schema.alerts)
    .where(eq(schema.alerts.orgId, org.id))
    .orderBy(desc(schema.alerts.createdAt))
    .limit(6);
  const readiness = await db.select().from(schema.readinessItems).where(eq(schema.readinessItems.orgId, org.id));
  const progress = readinessProgress(readiness);
  const flags = profileFlags(org);
  const budget = org.samApiKey ? await samBudgetStatus(org.id, org.samApiTier) : null;

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="md:col-span-2 space-y-6">
        <section>
          <SectionTitle>Top matches</SectionTitle>
          {topMatches.length === 0 ? (
            <Card>
              <p className="text-sm text-black/60">
                No opportunities yet. <Link href="/search" className="underline">Run a search</Link> against
                Grants.gov (no key needed) or SAM.gov (API key in Settings).
              </p>
            </Card>
          ) : (
            <div className="grid gap-3">{topMatches.map((o) => <MatchCard key={o.id} opp={o} />)}</div>
          )}
        </section>
        <section>
          <SectionTitle>Deadlines in the next 14 days</SectionTitle>
          {deadlines.length === 0 ? (
            <Card><p className="text-sm text-black/60">Nothing due in the next two weeks.</p></Card>
          ) : (
            <div className="grid gap-3">{deadlines.map((o) => <MatchCard key={o.id} opp={o} />)}</div>
          )}
        </section>
      </div>
      <div className="space-y-6">
        <section>
          <SectionTitle>Readiness</SectionTitle>
          <Card>
            <p className="text-sm">
              <span className="font-semibold">{progress.done}</span> of {progress.total} checklist items done
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded bg-black/10">
              <div className="h-full bg-accent" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            {flags.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-black/60">
                {flags.map((f) => (
                  <li key={f.field}>
                    <Link href={f.href} className="underline decoration-dotted">{f.message}</Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/readiness" className="mt-3 inline-block text-sm text-accent underline">
              Open checklist
            </Link>
          </Card>
        </section>
        <section>
          <SectionTitle>Pursuits</SectionTitle>
          <Card>
            <p className="text-sm">{pursuits.length} active pursuit{pursuits.length === 1 ? "" : "s"}</p>
            <Link href="/pursuits" className="mt-1 inline-block text-sm text-accent underline">
              Open board
            </Link>
          </Card>
        </section>
        {budget && (
          <section>
            <SectionTitle>SAM.gov API budget</SectionTitle>
            <Card>
              <p className="text-sm">
                {budget.used} / {budget.budget} requests used today ({org.samApiTier} key)
              </p>
              {org.samApiTier === "personal" && (
                <p className="mt-1 text-xs text-black/50">
                  Personal keys allow ~10/day. Apply for a system account (readiness checklist) for ~1,000/day.
                </p>
              )}
            </Card>
          </section>
        )}
        <section>
          <SectionTitle>Activity</SectionTitle>
          <Card>
            {alerts.length === 0 ? (
              <p className="text-sm text-black/60">No activity yet.</p>
            ) : (
              <ul className="space-y-2 text-xs text-black/70">
                {alerts.map((a) => (
                  <li key={a.id}>
                    <span className="rounded bg-black/5 px-1 py-0.5">{a.kind}</span> {a.message}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
