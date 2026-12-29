// CLI smoke test: pull live Grants.gov opportunities (unauthenticated) into the
// first entity and score them. Usage: npm run sync:grants -- "keyword"
import { getDb, schema } from "../src/db";
import { searchGrants, normalizeGrant } from "../src/lib/grantsgov";
import { scoreOpportunity } from "../src/lib/scoring";
import { and, eq } from "drizzle-orm";

async function main() {
  const keyword = process.argv[2] ?? "maintenance";
  const db = await getDb();
  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) {
    console.error("No entity — run `npm run db:seed` first.");
    process.exit(1);
  }
  console.log(`Searching Grants.gov for "${keyword}"...`);
  const { hits, hitCount } = await searchGrants({ keyword, rows: 10 });
  console.log(`hitCount=${hitCount}, pulled=${hits.length}`);
  for (const hit of hits) {
    const n = normalizeGrant(hit);
    const [existing] = await db
      .select()
      .from(schema.opportunities)
      .where(
        and(
          eq(schema.opportunities.orgId, org.id),
          eq(schema.opportunities.source, n.source),
          eq(schema.opportunities.sourceId, n.sourceId)
        )
      );
    const row = existing
      ? existing
      : (await db.insert(schema.opportunities).values({ orgId: org.id, ...n }).returning())[0];
    const fit = scoreOpportunity(row, org);
    await db
      .update(schema.opportunities)
      .set({
        fitScore: fit.score,
        futureFitScore: fit.futureScore,
        eligibilityGate: fit.gate,
        recommendation: fit.recommendation,
        scoreBreakdown: { factors: fit.factors, reasons: fit.reasons, improvements: fit.improvements, gateReasons: fit.gateReasons },
        scoredAt: new Date(),
      })
      .where(eq(schema.opportunities.id, row.id));
    console.log(`  [${fit.score}/100 ${fit.recommendation}] ${n.title.slice(0, 80)}`);
  }
  console.log("done");
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
